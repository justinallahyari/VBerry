import { computed, onMounted, onUnmounted, ref } from 'vue'
import {
  DEFAULT_SETTINGS,
  type ActiveView,
  type RuntimeMessage,
  type SavedPanel,
  type Settings,
  type TabTreeMap,
} from '@/shared/types'
import {
  loadInitialSidepanelState,
  loadVirtualGroupMap,
  normalizeSettings,
  STORAGE_KEYS,
  toArray,
  updateTreeMeta,
} from '@/shared/storage'
import { createNewTab, getTargetWindowId } from '@/shared/env'
import {
  materializeSavedPanel,
  safeQueryTabGroups,
  syncCollapseOnSwitch,
  UNGROUPED_ID,
} from '@/shared/groups'
import { restorePersistedSessionIfNeeded } from '@/shared/session-state'
import { applyVisualTheme } from '@/shared/themes'
import { unfoldAncestors } from '@/shared/tree'

type TabPanelView =
  | { kind: 'ungrouped' }
  | { kind: 'group'; groupId: number }
  | { kind: 'saved'; savedId: string }

function isUtilityView(view: ActiveView): boolean {
  return (
    view.kind === 'search' ||
    view.kind === 'bookmarks' ||
    view.kind === 'history' ||
    view.kind === 'snapshots'
  )
}

export function resolvePopupInitialView(
  settings: Settings,
  fallbackTabView: ActiveView
): ActiveView {
  switch (settings.popupDefaultView) {
    case 'tabs':
      return fallbackTabView
    case 'bookmarks':
      return settings.showBookmarksPanel ? { kind: 'bookmarks' } : fallbackTabView
    case 'history':
      return settings.showHistoryPanel ? { kind: 'history' } : fallbackTabView
    case 'snapshots':
      return settings.showSnapshotsPanel ? { kind: 'snapshots' } : fallbackTabView
    case 'search':
    default:
      return settings.unifiedSearch ? { kind: 'search' } : fallbackTabView
  }
}

/**
 * Pure active-tab selector used when Chrome/Vivaldi returns a window's tab list.
 * Prefers an authoritative `tab.active === true`; when Vivaldi transiently omits `active`
 * (e.g. unfocused window / sidepanel focused), preserves `currentActiveId` if still open
 * before falling back to `highlighted` and `lastAccessed`.
 */
export function pickActiveTabIdFromList(
  winTabs: chrome.tabs.Tab[],
  currentActiveId: number | null,
  excludeIds?: Set<number>
): { id: number | null; authoritative: boolean } {
  const candidates = winTabs.filter(
    (t): t is chrome.tabs.Tab & { id: number } => t.id !== undefined && !excludeIds?.has(t.id)
  )

  const direct = candidates.find(t => t.active)
  if (direct) return { id: direct.id, authoritative: true }

  if (
    currentActiveId !== null &&
    !excludeIds?.has(currentActiveId) &&
    candidates.some(t => t.id === currentActiveId)
  ) {
    return { id: currentActiveId, authoritative: false }
  }

  const highlighted = candidates.find(t => t.highlighted)
  if (highlighted) return { id: highlighted.id, authoritative: false }

  const remaining = candidates
    .slice()
    .sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0) || a.index - b.index)
  return { id: remaining[0]?.id ?? null, authoritative: false }
}

function applyThemeAndCss(s: Settings): void {
  const root = document.documentElement
  applyVisualTheme(s, root)
  root.setAttribute('data-density', s.density)
  root.style.setProperty('--font-size', `${s.fontSize}px`)
  root.style.setProperty('--icon-size', `${s.iconSize}px`)
  root.style.setProperty('--ui-icon-size', `${s.uiIconSize}px`)
  root.style.setProperty('--tab-ctrl-icon-size', `${s.tabControlIconSize}px`)
  root.style.setProperty('--panel-bar-size', `${s.panelBarSize}px`)
  root.style.setProperty('--groups-bar-size', `${s.groupsBarSize}px`)
  root.style.setProperty('--search-bar-size', `${s.searchBarSize}px`)

  let styleEl = document.getElementById('vberry-custom-css') as HTMLStyleElement | null
  if (s.customCss.trim()) {
    if (!styleEl) {
      styleEl = document.createElement('style')
      styleEl.id = 'vberry-custom-css'
      document.head.appendChild(styleEl)
    }
    styleEl.textContent = s.customCss
  } else if (styleEl) {
    styleEl.remove()
  }
}

export function useChromeWindow(hooks: {
  mode?: 'sidepanel' | 'popup'
  onCommand?: (command: string) => void
  onTabActivatedReset?: (tabId: number) => void
  onTabRemovedCleanup?: (tabId: number) => void
  onViewChanged?: () => void
}) {
  const isPopup = hooks.mode === 'popup'
  const windowId = ref<number>(-1)
  const tabs = ref<chrome.tabs.Tab[]>([])
  const groups = ref<chrome.tabGroups.TabGroup[]>([])
  const savedPanels = ref<SavedPanel[]>([])
  const treeMeta = ref<TabTreeMap>({})
  const virtualGroupMap = ref<Record<number, string>>({})
  const settings = ref<Settings>({ ...DEFAULT_SETTINGS })

  const activeView = ref<ActiveView>(
    isPopup && DEFAULT_SETTINGS.unifiedSearch ? { kind: 'search' } : { kind: 'ungrouped' }
  )
  const lastTabView = ref<TabPanelView>({ kind: 'ungrouped' })
  const activeTabId = ref<number | null>(null)

  let boundToCurrentWindow = false
  let refreshTimer: ReturnType<typeof setTimeout> | undefined
  let pendingFollowActive = false
  let activeRetryTimers: ReturnType<typeof setTimeout>[] = []
  let refreshSeq = 0
  let lastActiveRemovedAt = 0
  const recentlyRemovedIds = new Map<number, ReturnType<typeof setTimeout>>()
  const isDocHidden = () =>
    typeof document !== 'undefined' && document.visibilityState === 'hidden'
  let visibleSince = isDocHidden() ? Infinity : Date.now()
  let panelPort: chrome.runtime.Port | null = null

  function clearActiveRetryTimers() {
    for (const t of activeRetryTimers) clearTimeout(t)
    activeRetryTimers = []
  }

  function rememberRemovedIds(ids: number[]) {
    for (const id of ids) {
      const prev = recentlyRemovedIds.get(id)
      if (prev) clearTimeout(prev)
      recentlyRemovedIds.set(
        id,
        setTimeout(() => recentlyRemovedIds.delete(id), 1500)
      )
    }
  }

  function getRecentlyRemovedSet(): Set<number> | undefined {
    return recentlyRemovedIds.size > 0 ? new Set(recentlyRemovedIds.keys()) : undefined
  }

  // Coalesced non-starving scheduler: batches bursts within 35ms without pushing out the deadline
  function scheduleRefresh(followActive = false) {
    if (followActive) pendingFollowActive = true
    if (refreshTimer !== undefined) return
    refreshTimer = setTimeout(() => {
      refreshTimer = undefined
      const follow = pendingFollowActive
      pendingFollowActive = false
      void refreshChromeState(follow)
    }, 35)
  }

  const savedPanelIdSet = computed(() => new Set(savedPanels.value.map(p => p.id)))

  const partitionedTabs = computed(() => {
    const pinned: chrome.tabs.Tab[] = []
    const ungrouped: chrome.tabs.Tab[] = []
    const byGroupId = new Map<number, chrome.tabs.Tab[]>()
    const bySavedId = new Map<string, chrome.tabs.Tab[]>()
    const vmap = virtualGroupMap.value
    const validSaved = savedPanelIdSet.value

    for (const t of tabs.value) {
      if (t.pinned) {
        pinned.push(t)
      } else if (t.groupId !== UNGROUPED_ID) {
        const list = byGroupId.get(t.groupId)
        if (list) list.push(t)
        else byGroupId.set(t.groupId, [t])
      } else if (t.id !== undefined && vmap[t.id] && validSaved.has(vmap[t.id])) {
        const vid = vmap[t.id]
        const list = bySavedId.get(vid)
        if (list) list.push(t)
        else bySavedId.set(vid, [t])
      } else {
        ungrouped.push(t)
      }
    }
    return { pinned, ungrouped, byGroupId, bySavedId }
  })

  const pinnedTabs = computed(() => partitionedTabs.value.pinned)
  const ungroupedTabs = computed(() => partitionedTabs.value.ungrouped)
  const tabsByGroupId = computed(() => partitionedTabs.value.byGroupId)
  const tabsBySavedId = computed(() => partitionedTabs.value.bySavedId)

  const unmaterializedSavedPanels = computed(() => {
    const liveTitles = new Set(groups.value.map(g => (g.title ?? '').trim().toLowerCase()))
    return savedPanels.value.filter(p => !liveTitles.has(p.title.trim().toLowerCase()))
  })

  const activeSavedPanel = computed(() => {
    const view = activeView.value
    if (view.kind !== 'saved') return null
    return savedPanels.value.find(p => p.id === view.savedId) ?? null
  })

  const activeGroupTitle = computed(() => {
    const view = activeView.value
    if (view.kind === 'ungrouped') return 'Ungrouped'
    if (view.kind === 'group') {
      const g = groups.value.find(x => x.id === view.groupId)
      return g?.title?.trim() || 'Group'
    }
    if (view.kind === 'saved') return activeSavedPanel.value?.title || 'Group'
    return ''
  })

  function viewForTab(
    tab: chrome.tabs.Tab,
    liveGroups: chrome.tabGroups.TabGroup[] = groups.value
  ): TabPanelView {
    if (tab.groupId !== UNGROUPED_ID && liveGroups.some(g => g.id === tab.groupId)) {
      return { kind: 'group', groupId: tab.groupId }
    }
    const sid = tab.id !== undefined ? virtualGroupMap.value[tab.id] : undefined
    if (sid && savedPanelIdSet.value.has(sid)) {
      return { kind: 'saved', savedId: sid }
    }
    return { kind: 'ungrouped' }
  }

  /**
   * Atomically update tree metadata in session storage while reflecting the change immediately
   * in local reactive state (prevents stale overwrites against background service worker writes).
   */
  async function mutateTreeMeta(
    updater: (meta: TabTreeMap) => TabTreeMap | null
  ): Promise<TabTreeMap> {
    const optimistic = updater({ ...treeMeta.value })
    if (optimistic !== null) treeMeta.value = optimistic
    const committed = await updateTreeMeta(updater)
    treeMeta.value = committed
    return committed
  }

  function ensureAncestorsUnfolded(tabId: number) {
    if (unfoldAncestors(tabId, treeMeta.value) !== null) {
      void mutateTreeMeta(meta => unfoldAncestors(tabId, meta))
    }
  }

  function stampActiveFlag(list: chrome.tabs.Tab[], activeId: number | null): chrome.tabs.Tab[] {
    return list.map(t => {
      const shouldBeActive = activeId !== null && t.id === activeId
      return t.active === shouldBeActive ? t : { ...t, active: shouldBeActive }
    })
  }

  function applyActiveTab(
    tabId: number,
    opts: { followView: boolean; unfold: boolean; resetSelection?: boolean }
  ): boolean {
    clearActiveRetryTimers()
    const timer = recentlyRemovedIds.get(tabId)
    if (timer) {
      clearTimeout(timer)
      recentlyRemovedIds.delete(tabId)
    }

    activeTabId.value = tabId
    if (opts.resetSelection) hooks.onTabActivatedReset?.(tabId)
    if (opts.unfold) ensureAncestorsUnfolded(tabId)

    const known = tabs.value.find(t => t.id === tabId)
    if (known) {
      tabs.value = stampActiveFlag(tabs.value, tabId)
      if (!known.pinned) {
        const nextView = viewForTab(known)
        lastTabView.value = nextView
        if (opts.followView && !isPopup && !isUtilityView(activeView.value)) {
          activeView.value = nextView
        }
      }
      return true
    }
    return false
  }

  function markTabActive(tabId: number) {
    applyActiveTab(tabId, { followView: false, unfold: true })
  }

  async function resolveInitialWindowId(): Promise<number> {
    try {
      const cur = await chrome.windows.getCurrent()
      if (cur.id !== undefined && cur.type === 'normal') {
        boundToCurrentWindow = true
        return cur.id
      }
    } catch {
      // Fallback for Vivaldi Web Panel contexts
    }
    boundToCurrentWindow = false
    return getTargetWindowId()
  }

  async function resolveWindowActiveTabId(
    winTabs: chrome.tabs.Tab[],
    excludeIds?: Set<number>
  ): Promise<{ id: number | null; authoritative: boolean }> {
    const validIds = new Set(winTabs.map(t => t.id).filter((id): id is number => id !== undefined))
    const direct = winTabs.find(t => t.active && t.id !== undefined && !excludeIds?.has(t.id))
    if (direct?.id !== undefined) return { id: direct.id, authoritative: true }

    try {
      const activeInWin = await chrome.tabs.query({ windowId: windowId.value, active: true })
      const match = activeInWin.find(
        t => t.id !== undefined && validIds.has(t.id) && !excludeIds?.has(t.id)
      )
      if (match?.id !== undefined) return { id: match.id, authoritative: true }
    } catch {
      // Fallback below
    }

    try {
      const win = await chrome.windows.get(windowId.value, { populate: true })
      const match = win.tabs?.find(
        t => t.active && t.id !== undefined && validIds.has(t.id) && !excludeIds?.has(t.id)
      )
      if (match?.id !== undefined) return { id: match.id, authoritative: true }
    } catch {
      // Fallback below
    }

    try {
      const anyActive = await chrome.tabs.query({ active: true })
      const match = anyActive.find(
        t => t.id !== undefined && validIds.has(t.id) && !excludeIds?.has(t.id)
      )
      if (match?.id !== undefined) return { id: match.id, authoritative: true }
    } catch {
      // Fallback below
    }

    return pickActiveTabIdFromList(winTabs, activeTabId.value, excludeIds)
  }

  async function refreshChromeState(followActive = false) {
    const seq = ++refreshSeq
    if (windowId.value < 0) windowId.value = await resolveInitialWindowId()
    if (windowId.value < 0) return

    const [winTabs, winGroups] = await Promise.all([
      chrome.tabs.query({ windowId: windowId.value }),
      safeQueryTabGroups({ windowId: windowId.value }),
    ])
    if (seq !== refreshSeq) return

    const excludeIds = getRecentlyRemovedSet()
    const resolved = await resolveWindowActiveTabId(winTabs, excludeIds)
    if (seq !== refreshSeq) return

    if (resolved.authoritative && resolved.id !== null) {
      clearActiveRetryTimers()
      activeTabId.value = resolved.id
    } else if (
      activeTabId.value === null ||
      !winTabs.some(t => t.id === activeTabId.value) ||
      excludeIds?.has(activeTabId.value)
    ) {
      activeTabId.value = resolved.id
    }

    const effectiveActiveId = resolved.authoritative ? resolved.id : activeTabId.value
    const sortedTabs = winTabs.slice().sort((a, b) => a.index - b.index)
    tabs.value = stampActiveFlag(sortedTabs, effectiveActiveId)
    groups.value = winGroups

    const curView = activeView.value
    if (curView.kind === 'group' && !winGroups.some(g => g.id === curView.groupId)) {
      activeView.value = { kind: 'ungrouped' }
    } else if (curView.kind === 'saved' && !savedPanels.value.some(p => p.id === curView.savedId)) {
      activeView.value = { kind: 'ungrouped' }
    }

    if (followActive && effectiveActiveId !== null) {
      const activeTab = tabs.value.find(t => t.id === effectiveActiveId)
      if (activeTab && !activeTab.pinned) {
        const nextView = viewForTab(activeTab, winGroups)
        lastTabView.value = nextView
        if (!isPopup && !isUtilityView(activeView.value)) {
          activeView.value = nextView
        }
      }
    }
  }

  function scheduleActiveSyncAfterRemove(removedIds: number[]) {
    rememberRemovedIds(removedIds)
    clearActiveRetryTimers()
    void refreshChromeState(false)
    for (const delay of [60, 200, 450]) {
      activeRetryTimers.push(
        setTimeout(() => {
          void refreshChromeState(false)
        }, delay)
      )
    }
  }

  async function selectView(view: ActiveView) {
    activeView.value = view
    if (view.kind === 'ungrouped' || view.kind === 'group' || view.kind === 'saved') {
      lastTabView.value = view
    }
    hooks.onViewChanged?.()
    if (settings.value.autoCollapseInactiveGroups && windowId.value >= 0) {
      if (view.kind === 'group') await syncCollapseOnSwitch(windowId.value, view.groupId)
      else if (view.kind === 'ungrouped') await syncCollapseOnSwitch(windowId.value, UNGROUPED_ID)
    }
  }

  async function openTabInTarget(
    target: number | SavedPanel,
    url?: string,
    background = false
  ): Promise<void> {
    if (windowId.value < 0) windowId.value = await resolveInitialWindowId()
    if (windowId.value < 0) return

    const deferActivateInPopup = !background && isPopup && target !== UNGROUPED_ID

    if (typeof target === 'number') {
      const tab = await createNewTab({
        windowId: windowId.value,
        url,
        active: !background && !deferActivateInPopup,
      })
      if (target !== UNGROUPED_ID && tab.id !== undefined) {
        await chrome.tabs.group({ tabIds: tab.id, groupId: target }).catch(() => {})
        if (deferActivateInPopup) {
          await chrome.tabs.update(tab.id, { active: true }).catch(() => {})
        }
        if (!background) await selectView({ kind: 'group', groupId: target })
      } else if (!background) {
        await selectView(viewForTab(tab))
      }
      return
    }

    const res = await materializeSavedPanel(
      windowId.value,
      target,
      url,
      !background && !deferActivateInPopup
    )
    if (res.groupId !== null) {
      if (!background) await selectView({ kind: 'group', groupId: res.groupId })
    } else {
      virtualGroupMap.value = await loadVirtualGroupMap()
      if (!background) await selectView({ kind: 'saved', savedId: res.savedPanelId })
    }
    if (deferActivateInPopup && res.tab?.id !== undefined) {
      await chrome.tabs.update(res.tab.id, { active: true }).catch(() => {})
    }
  }

  async function openNewTabInActiveView(url?: string, background = false) {
    const view = activeView.value
    const tabView: TabPanelView = isUtilityView(view) ? lastTabView.value : (view as TabPanelView)
    if (tabView.kind === 'group' && groups.value.some(g => g.id === tabView.groupId)) {
      await openTabInTarget(tabView.groupId, url, background)
      return
    }
    if (tabView.kind === 'saved') {
      const panel = savedPanels.value.find(p => p.id === tabView.savedId)
      if (panel) {
        await openTabInTarget(panel, url, background)
        return
      }
    }
    await openTabInTarget(UNGROUPED_ID, url, background)
  }

  async function openUrlInSpecificTarget(
    url: string,
    target: number | SavedPanel,
    background = false
  ) {
    await openTabInTarget(target, url, background)
  }

  function onStorageChanged(changes: Record<string, chrome.storage.StorageChange>, area: string) {
    if (area === 'session') {
      if (changes[STORAGE_KEYS.treeMeta]) {
        treeMeta.value = (changes[STORAGE_KEYS.treeMeta].newValue as TabTreeMap) ?? {}
      }
      if (changes[STORAGE_KEYS.virtualGroups]) {
        virtualGroupMap.value =
          (changes[STORAGE_KEYS.virtualGroups].newValue as Record<number, string>) ?? {}
      }
    }
    if (area === 'local') {
      if (changes[STORAGE_KEYS.settings]) {
        settings.value = normalizeSettings(changes[STORAGE_KEYS.settings].newValue)
        applyThemeAndCss(settings.value)
        if (
          activeView.value.kind === 'search' &&
          (!settings.value.unifiedSearch ||
            (!isPopup && settings.value.hideUnifiedSearchInSidePanel))
        ) {
          activeView.value = lastTabView.value
        }
      }
      if (changes[STORAGE_KEYS.savedPanels]) {
        const nextPanels = toArray<SavedPanel>(changes[STORAGE_KEYS.savedPanels].newValue)
        savedPanels.value = nextPanels
        const curView = activeView.value
        if (curView.kind === 'saved' && !nextPanels.some(p => p.id === curView.savedId)) {
          activeView.value = { kind: 'ungrouped' }
        }
      }
    }
  }

  function onTabCreated(tab: chrome.tabs.Tab) {
    if (windowId.value >= 0 && tab.windowId !== windowId.value) return
    if (tab.id !== undefined) {
      const timer = recentlyRemovedIds.get(tab.id)
      if (timer) {
        clearTimeout(timer)
        recentlyRemovedIds.delete(tab.id)
      }
      if (!tabs.value.some(t => t.id === tab.id)) {
        const next = [...tabs.value, tab].sort((a, b) => a.index - b.index)
        if (tab.active) {
          activeTabId.value = tab.id
          tabs.value = stampActiveFlag(next, tab.id)
        } else {
          tabs.value = stampActiveFlag(next, activeTabId.value)
        }
      }
    }
    scheduleRefresh(Boolean(tab.active))
  }

  function onTabUpdated(
    tabId: number,
    changeInfo: Partial<chrome.tabs.Tab>,
    tab: chrome.tabs.Tab
  ) {
    if (windowId.value >= 0 && tab.windowId !== windowId.value) return
    if (tab.active && activeTabId.value !== tabId && !recentlyRemovedIds.has(tabId)) {
      applyActiveTab(tabId, { followView: false, unfold: false })
    }
    const idx = tabs.value.findIndex(t => t.id === tabId)
    if (idx !== -1) {
      const patched = tabs.value.slice()
      patched[idx] = { ...tab, active: tabId === activeTabId.value }
      tabs.value = patched
    }
    if (
      idx === -1 ||
      changeInfo.groupId !== undefined ||
      changeInfo.pinned !== undefined
    ) {
      scheduleRefresh(tabId === activeTabId.value && changeInfo.groupId !== undefined)
    }
  }

  function onTabRemoved(tabId: number, info: { windowId: number; isWindowClosing: boolean }) {
    if (info.isWindowClosing) return
    if (info.windowId !== windowId.value && !tabs.value.some(t => t.id === tabId)) return
    hooks.onTabRemovedCleanup?.(tabId)
    const wasActive = activeTabId.value === tabId
    tabs.value = tabs.value.filter(t => t.id !== tabId)
    if (wasActive) {
      lastActiveRemovedAt = Date.now()
      const fallback = pickActiveTabIdFromList(tabs.value, null, getRecentlyRemovedSet())
      if (fallback.id !== null) {
        activeTabId.value = fallback.id
        tabs.value = stampActiveFlag(tabs.value, fallback.id)
      }
      scheduleActiveSyncAfterRemove([tabId])
    } else {
      rememberRemovedIds([tabId])
      scheduleRefresh()
    }
  }

  function onTabReplaced(addedTabId: number, removedTabId: number) {
    if (activeTabId.value === removedTabId) {
      activeTabId.value = addedTabId
    }
    const idx = tabs.value.findIndex(t => t.id === removedTabId)
    if (idx !== -1) {
      const patched = tabs.value.slice()
      patched[idx] = {
        ...patched[idx],
        id: addedTabId,
        active: addedTabId === activeTabId.value,
      }
      tabs.value = patched
    }
    scheduleRefresh()
  }

  function onTabMoved(_tabId: number, info: { windowId: number }) {
    if (windowId.value >= 0 && info.windowId !== windowId.value) return
    scheduleRefresh()
  }

  function onTabAttached(_tabId: number, info: { newWindowId: number }) {
    if (windowId.value >= 0 && info.newWindowId !== windowId.value) return
    scheduleRefresh()
  }

  function onTabDetached(tabId: number, info: { oldWindowId: number }) {
    if (windowId.value >= 0 && info.oldWindowId !== windowId.value) return
    hooks.onTabRemovedCleanup?.(tabId)
    tabs.value = tabs.value.filter(t => t.id !== tabId)
    scheduleRefresh()
  }

  function onTabHighlighted(info: { tabIds: number[]; windowId: number }) {
    if (info.windowId !== windowId.value) return
    if (info.tabIds.length === 1) {
      const candidateId = info.tabIds[0]
      const currentMissing =
        activeTabId.value === null ||
        recentlyRemovedIds.has(activeTabId.value) ||
        !tabs.value.some(t => t.id === activeTabId.value)
      if (currentMissing && candidateId !== undefined) {
        applyActiveTab(candidateId, { followView: false, unfold: false })
      }
    }
    scheduleRefresh()
  }

  function onTabActivated(info: { tabId: number; windowId: number }) {
    if (
      windowId.value >= 0 &&
      info.windowId !== windowId.value &&
      !tabs.value.some(t => t.id === info.tabId)
    ) {
      return
    }
    refreshSeq++
    const activatedByClose = Date.now() - lastActiveRemovedAt < 800
    const known = applyActiveTab(info.tabId, {
      followView: true,
      unfold: true,
      resetSelection: !activatedByClose,
    })
    scheduleRefresh(!known)
  }

  function onGroupChanged(group?: chrome.tabGroups.TabGroup) {
    if (group && windowId.value >= 0 && group.windowId !== windowId.value) return
    scheduleRefresh()
  }

  function onRuntimeMessage(msg: RuntimeMessage) {
    if (!msg || typeof msg !== 'object') return
    if (msg.type === 'vberry:close-panel') {
      if (
        !isPopup &&
        !isDocHidden() &&
        msg.windowId === windowId.value &&
        (msg.openedBefore === undefined || visibleSince < msg.openedBefore)
      ) {
        window.close()
      }
      return
    }
    if (msg.type !== 'vberry:command') return
    if (msg.windowId !== undefined && msg.windowId !== windowId.value) return
    hooks.onCommand?.(msg.command)
  }

  function disconnectPanelPort() {
    panelPort?.disconnect()
    panelPort = null
  }

  function connectPanelPort() {
    if (isPopup || windowId.value < 0 || panelPort || isDocHidden() || !chrome.runtime?.connect) {
      return
    }
    try {
      const port = chrome.runtime.connect({ name: `vberry-sidepanel:${windowId.value}` })
      panelPort = port
      port.onMessage.addListener((msg: RuntimeMessage) => {
        onRuntimeMessage(msg)
      })
      port.onDisconnect.addListener(() => {
        if (panelPort === port) panelPort = null
      })
    } catch {
      // Ignore if extension context is reloading/invalidated
    }
  }

  function syncPanelPort() {
    if (isPopup || windowId.value < 0) return
    if (isDocHidden()) {
      visibleSince = Infinity
      disconnectPanelPort()
      return
    }
    if (visibleSince === Infinity) visibleSince = Date.now()
    connectPanelPort()
  }

  function onVisibilityChange() {
    syncPanelPort()
    if (!isDocHidden()) scheduleRefresh()
  }

  function onWindowFocusChanged(focusedWinId: number) {
    if (!boundToCurrentWindow && focusedWinId >= 0 && focusedWinId !== windowId.value) {
      void chrome.windows
        .get(focusedWinId)
        .then(win => {
          if (win.type === 'normal' && win.id !== undefined && win.id !== windowId.value) {
            disconnectPanelPort()
            windowId.value = win.id
            syncPanelPort()
            void refreshChromeState(true)
          }
        })
        .catch(() => {})
      return
    }
    if (focusedWinId === windowId.value || focusedWinId < 0) {
      scheduleRefresh()
    }
  }

  function onWindowFocus() {
    syncPanelPort()
    scheduleRefresh()
  }

  onMounted(async () => {
    chrome.storage.onChanged.addListener(onStorageChanged)
    await restorePersistedSessionIfNeeded()
    const state = await loadInitialSidepanelState()
    settings.value = state.settings
    savedPanels.value = state.savedPanels
    treeMeta.value = state.treeMeta
    virtualGroupMap.value = state.virtualGroups
    applyThemeAndCss(state.settings)
    if (isPopup) {
      activeView.value = resolvePopupInitialView(state.settings, lastTabView.value)
    }

    await refreshChromeState(true)
    if (isPopup) {
      activeView.value = resolvePopupInitialView(settings.value, lastTabView.value)
    } else {
      syncPanelPort()
    }

    chrome.tabs.onCreated.addListener(onTabCreated)
    chrome.tabs.onUpdated.addListener(onTabUpdated)
    chrome.tabs.onRemoved.addListener(onTabRemoved)
    chrome.tabs.onReplaced.addListener(onTabReplaced)
    chrome.tabs.onMoved.addListener(onTabMoved)
    chrome.tabs.onAttached.addListener(onTabAttached)
    chrome.tabs.onDetached.addListener(onTabDetached)
    chrome.tabs.onActivated.addListener(onTabActivated)
    chrome.tabs.onHighlighted?.addListener(onTabHighlighted)
    chrome.windows?.onFocusChanged?.addListener(onWindowFocusChanged)

    chrome.tabGroups?.onCreated?.addListener(onGroupChanged)
    chrome.tabGroups?.onUpdated?.addListener(onGroupChanged)
    chrome.tabGroups?.onRemoved?.addListener(onGroupChanged)
    chrome.tabGroups?.onMoved?.addListener(onGroupChanged)

    chrome.runtime.onMessage.addListener(onRuntimeMessage)
    window.addEventListener('focus', onWindowFocus)
    document.addEventListener('visibilitychange', onVisibilityChange)
  })

  onUnmounted(() => {
    disconnectPanelPort()
    clearTimeout(refreshTimer)
    clearActiveRetryTimers()
    for (const t of recentlyRemovedIds.values()) clearTimeout(t)
    recentlyRemovedIds.clear()

    chrome.tabs.onCreated.removeListener(onTabCreated)
    chrome.tabs.onUpdated.removeListener(onTabUpdated)
    chrome.tabs.onRemoved.removeListener(onTabRemoved)
    chrome.tabs.onReplaced.removeListener(onTabReplaced)
    chrome.tabs.onMoved.removeListener(onTabMoved)
    chrome.tabs.onAttached.removeListener(onTabAttached)
    chrome.tabs.onDetached.removeListener(onTabDetached)
    chrome.tabs.onActivated.removeListener(onTabActivated)
    chrome.tabs.onHighlighted?.removeListener(onTabHighlighted)
    chrome.windows?.onFocusChanged?.removeListener(onWindowFocusChanged)

    chrome.tabGroups?.onCreated?.removeListener(onGroupChanged)
    chrome.tabGroups?.onUpdated?.removeListener(onGroupChanged)
    chrome.tabGroups?.onRemoved?.removeListener(onGroupChanged)
    chrome.tabGroups?.onMoved?.removeListener(onGroupChanged)

    chrome.storage.onChanged.removeListener(onStorageChanged)
    chrome.runtime.onMessage.removeListener(onRuntimeMessage)
    window.removeEventListener('focus', onWindowFocus)
    document.removeEventListener('visibilitychange', onVisibilityChange)
  })

  return {
    windowId,
    tabs,
    groups,
    savedPanels,
    treeMeta,
    virtualGroupMap,
    settings,
    activeView,
    activeTabId,
    pinnedTabs,
    ungroupedTabs,
    tabsByGroupId,
    tabsBySavedId,
    unmaterializedSavedPanels,
    activeGroupTitle,
    refreshChromeState,
    scheduleActiveSyncAfterRemove,
    markTabActive,
    mutateTreeMeta,
    selectView,
    openNewTabInActiveView,
    openUrlInSpecificTarget,
  }
}
