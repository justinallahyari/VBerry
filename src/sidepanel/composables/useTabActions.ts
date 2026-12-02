import { ref, type ComputedRef, type Ref } from 'vue'
import type { SavedPanel, TreeTabNode } from '@/shared/types'
import { shortHost } from '@/shared/format'
import { loadSavedPanels, loadVirtualGroupMap, saveSavedPanels } from '@/shared/storage'
import { createNewTab, getTargetWindowId } from '@/shared/env'
import {
  applyDropToTreeMeta,
  computeRawDropIndex,
  getSubtreeIds,
  indentTabs,
  outdentTabs,
  planSequentialTabMoves,
  resolveDragSelection,
  setAllFolded,
  sortPanelTabsPreservingTrees,
  toggleFold,
} from '@/shared/tree'
import {
  assignTabsToVirtualGroup,
  bookmarkGroupTabs,
  captureSnapshot,
  createGroupWithTab,
  materializeSavedPanel,
  moveTabsToGroup,
  moveTabsToSavedPanel,
  pickNextGroupColor,
  requestDiscardTabs,
  UNGROUPED_ID,
} from '@/shared/groups'
import type { GroupModalState } from '../components/GroupModal.vue'
import type { GroupMenuState, TabMenuState, WindowMenuTarget } from '../components/SidePanelMenus.vue'
import { endTabDrag, readTabDragData } from './tabDrag'
import type { useChromeWindow } from './useChromeWindow'

export function useTabActions(ctx: {
  win: ReturnType<typeof useChromeWindow>
  isPopup: boolean
  activeTabList: ComputedRef<TreeTabNode[]>
  searchQuery: Ref<string>
  searchCursor: Ref<number>
  selectedIds: Ref<Set<number>>
  lastClickedId: Ref<number | null>
  dragOverPanelKey: Ref<string | null>
  tabMenu: Ref<TabMenuState | null>
  groupMenu: Ref<GroupMenuState | null>
  closeMenus: () => void
}) {
  const {
    win,
    isPopup,
    activeTabList,
    searchQuery,
    searchCursor,
    selectedIds,
    lastClickedId,
    dragOverPanelKey,
    tabMenu,
    groupMenu,
    closeMenus,
  } = ctx

  const groupModal = ref<GroupModalState | null>(null)
  let deferredMultiClickTabId: number | null = null

  function pruneFromSelection(idsToRemove: number[]) {
    if (selectedIds.value.size === 0) return
    let changed = false
    const next = new Set(selectedIds.value)
    for (const id of idsToRemove) {
      if (next.delete(id)) changed = true
    }
    if (changed) selectedIds.value = next
  }

  function resolveContextTargetTabs(clickedTab: chrome.tabs.Tab): chrome.tabs.Tab[] {
    if (
      clickedTab.id !== undefined &&
      selectedIds.value.size > 1 &&
      selectedIds.value.has(clickedTab.id)
    ) {
      const selected = selectedIds.value
      const byId = new Map(
        win.tabs.value.filter(t => t.id !== undefined).map(t => [t.id as number, t])
      )
      // Preserve visible tree order first, then any selected pinned/hidden tabs in window order
      const ordered: chrome.tabs.Tab[] = []
      const seen = new Set<number>()
      for (const node of activeTabList.value) {
        if (selected.has(node.id) && !seen.has(node.id)) {
          ordered.push(node.tab)
          seen.add(node.id)
        }
      }
      for (const tab of win.tabs.value) {
        if (tab.id !== undefined && selected.has(tab.id) && !seen.has(tab.id)) {
          ordered.push(byId.get(tab.id) ?? tab)
          seen.add(tab.id)
        }
      }
      if (ordered.length > 0) return ordered
    }
    return [clickedTab]
  }

  async function commitSingleTabActivate(tabId: number) {
    selectedIds.value = new Set()
    lastClickedId.value = tabId
    win.markTabActive(tabId)
    if (win.settings.value.clearSearchOnSelect && searchQuery.value) {
      searchQuery.value = ''
      searchCursor.value = -1
    }
    await chrome.tabs.update(tabId, { active: true }).catch(() => {})
    if (isPopup) window.close()
  }

  async function activateTab(tabId: number, e?: MouseEvent) {
    if (e && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      deferredMultiClickTabId = null
      const next = new Set(selectedIds.value)
      if (next.has(tabId)) next.delete(tabId)
      else next.add(tabId)
      selectedIds.value = next
      lastClickedId.value = tabId
      return
    }

    if (e && e.shiftKey) {
      e.preventDefault()
      deferredMultiClickTabId = null
      const visible = activeTabList.value.filter(n => !n.hidden).map(n => n.id)
      const activeId = win.activeTabId.value
      const anchorId =
        selectedIds.value.size > 0
          ? (lastClickedId.value ?? activeId)
          : (activeId ?? lastClickedId.value)
      const a = anchorId !== null ? visible.indexOf(anchorId) : -1
      const b = visible.indexOf(tabId)
      if (a !== -1 && b !== -1) {
        const [start, end] = a < b ? [a, b] : [b, a]
        selectedIds.value = new Set(visible.slice(start, end + 1))
        lastClickedId.value = anchorId
      } else {
        selectedIds.value = new Set([tabId])
        lastClickedId.value = tabId
      }
      return
    }

    // Pressing down on an already-multi-selected tab defers single-tab activation to click
    // so dragging multiple highlighted tabs does not wipe out the selection on mousedown.
    if (e && selectedIds.value.size > 1 && selectedIds.value.has(tabId)) {
      deferredMultiClickTabId = tabId
      return
    }

    deferredMultiClickTabId = null
    await commitSingleTabActivate(tabId)
  }

  async function handleTabClick(tabId: number, e: MouseEvent) {
    if (deferredMultiClickTabId !== tabId || e.metaKey || e.ctrlKey || e.shiftKey) return
    deferredMultiClickTabId = null
    await commitSingleTabActivate(tabId)
  }

  /**
   * Inline close (X button or middle-click) ALWAYS closes only `tabId`, preserving any
   * remaining multi-selection. Bulk closing multiple highlighted tabs happens only via context menu.
   */
  async function closeTab(tabId: number) {
    const closingActive = win.activeTabId.value === tabId
    pruneFromSelection([tabId])
    try {
      await chrome.tabs.remove([tabId])
      win.tabs.value = win.tabs.value.filter(t => t.id !== tabId)
    } catch {
      // Ignore if tab was already closed
    }
    if (closingActive || win.activeTabId.value === null) {
      win.scheduleActiveSyncAfterRemove([tabId])
    }
  }

  async function handleToggleFold(tabId: number) {
    await win.mutateTreeMeta(meta => toggleFold(tabId, meta))
  }

  async function handleToggleMute(tab: chrome.tabs.Tab) {
    if (tab.id === undefined) return
    await chrome.tabs.update(tab.id, { muted: !tab.mutedInfo?.muted }).catch(() => {})
  }

  async function moveTabsSequentially(
    liveTabs: chrome.tabs.Tab[],
    moveIds: number[],
    rawIdx: number
  ): Promise<void> {
    const tabOrder = liveTabs
      .slice()
      .sort((a, b) => a.index - b.index)
      .map(t => t.id)
      .filter((id): id is number => id !== undefined)
    const steps = planSequentialTabMoves(tabOrder, moveIds, rawIdx)
    for (const step of steps) {
      await chrome.tabs.move(step.tabId, { index: step.index }).catch(() => {})
    }
  }

  async function moveTabsAcrossWindows(
    moveIds: number[],
    destWindowId: number,
    startIndex: number,
    pinnedIds?: Set<number>
  ): Promise<void> {
    for (let i = 0; i < moveIds.length; i++) {
      const id = moveIds[i]
      const index = startIndex < 0 ? -1 : startIndex + i
      await chrome.tabs.move(id, { windowId: destWindowId, index }).catch(() => {})
      if (pinnedIds?.has(id)) {
        await chrome.tabs.update(id, { pinned: true }).catch(() => {})
      }
    }
  }

  async function resolveDropPlan(
    draggedId: number,
    draggedIdsOverride: number[] | undefined,
    targetId: number | null
  ): Promise<{
    isCrossWindow: boolean
    draggingMulti: boolean
    plan: NonNullable<ReturnType<typeof resolveDragSelection>>
  } | null> {
    const isLocal = win.tabs.value.some(t => t.id === draggedId)
    if (isLocal) {
      const draggingMulti = selectedIds.value.size > 1 && selectedIds.value.has(draggedId)
      const draggedInput = draggingMulti
        ? [...selectedIds.value]
        : draggedIdsOverride?.length
          ? draggedIdsOverride
          : [draggedId]
      const plan = resolveDragSelection(win.tabs.value, win.treeMeta.value, draggedInput, targetId)
      if (!plan) return null
      return { isCrossWindow: false, draggingMulti, plan }
    }

    // Cross-window drag: inspect source tab's window and resolve full dragged selection/subtrees there
    const sourceTab = await chrome.tabs.get?.(draggedId).catch(() => null)
    if (!sourceTab || sourceTab.windowId === undefined) return null

    if (win.windowId.value < 0) win.windowId.value = await getTargetWindowId()
    if (win.windowId.value < 0) return null

    // Chromium forbids moving tabs between normal and private/incognito windows
    let destIncognito = win.tabs.value[0]?.incognito
    if (destIncognito === undefined) {
      const destWin = await chrome.windows?.get?.(win.windowId.value).catch(() => null)
      destIncognito = destWin?.incognito ?? false
    }
    if (Boolean(sourceTab.incognito) !== Boolean(destIncognito)) return null

    const sourceTabs = (
      await chrome.tabs.query({ windowId: sourceTab.windowId }).catch(() => [] as chrome.tabs.Tab[])
    ).sort((a, b) => a.index - b.index)
    const draggedInput = draggedIdsOverride?.length ? draggedIdsOverride : [draggedId]
    const plan = resolveDragSelection(sourceTabs, win.treeMeta.value, draggedInput, null)
    if (!plan) return null
    return { isCrossWindow: true, draggingMulti: false, plan }
  }

  async function listOtherOpenWindows(incognito = false): Promise<WindowMenuTarget[]> {
    try {
      const all = await chrome.windows.getAll({ populate: true, windowTypes: ['normal'] })
      const curWinId = win.windowId.value
      const result: WindowMenuTarget[] = []
      let num = 1
      for (const w of all) {
        if (w.id === undefined || w.id === curWinId) continue
        if (Boolean(w.incognito) !== Boolean(incognito)) continue
        const wTabs = w.tabs ?? []
        const activeTab = wTabs.find(t => t.active) ?? wTabs[0]
        const rawTitle =
          activeTab?.title?.trim() || shortHost(activeTab?.url || activeTab?.pendingUrl)
        result.push({
          id: w.id,
          title: rawTitle || `Window ${num}`,
          tabCount: wTabs.length,
        })
        num++
      }
      return result
    } catch {
      return []
    }
  }

  async function handleDropTab(
    draggedId: number,
    targetId: number | null,
    position: 'before' | 'into' | 'after',
    draggedIdsOverride?: number[]
  ) {
    deferredMultiClickTabId = null
    const resolved = await resolveDropPlan(draggedId, draggedIdsOverride, targetId)
    if (!resolved) return
    const { isCrossWindow, draggingMulti, plan } = resolved

    if (isCrossWindow) {
      const destWinId = win.windowId.value
      if (destWinId < 0) return

      const targetTab = targetId !== null ? win.tabs.value.find(t => t.id === targetId) : undefined
      if (targetId !== null && !targetTab) return

      const panelTabs = activeTabList.value.map(n => n.tab)
      const insertIdx =
        targetId === null
          ? panelTabs.length
            ? panelTabs.reduce((m, t) => Math.max(m, t.index), 0) + 1
            : win.tabs.value.length
          : computeRawDropIndex(win.tabs.value, win.treeMeta.value, targetId, position)

      await moveTabsAcrossWindows(plan.moveIds, destWinId, insertIdx)

      const destGroupId = targetTab
        ? targetTab.groupId
        : win.activeView.value.kind === 'group'
          ? win.activeView.value.groupId
          : UNGROUPED_ID
      if (destGroupId !== UNGROUPED_ID) {
        await moveTabsToGroup(plan.moveIds, destGroupId).catch(() => {})
      }

      const destVirtual = targetTab
        ? (win.virtualGroupMap.value[targetId!] ?? null)
        : win.activeView.value.kind === 'saved'
          ? win.activeView.value.savedId
          : null
      if (
        destVirtual !== null ||
        plan.moveIds.some(id => Boolean(win.virtualGroupMap.value[id]))
      ) {
        win.virtualGroupMap.value = await assignTabsToVirtualGroup(plan.moveIds, destVirtual)
      }

      await win.mutateTreeMeta(meta =>
        applyDropToTreeMeta(meta, plan.draggedRootIds, targetId, position)
      )
      await win.refreshChromeState()
      return
    }

    if (targetId === null) {
      const panelTabs = activeTabList.value.map(n => n.tab)
      if (!panelTabs.length) return
      const maxIdx = panelTabs.reduce((m, t) => Math.max(m, t.index), 0)
      await moveTabsSequentially(win.tabs.value, plan.moveIds, maxIdx + 1)
      await win.mutateTreeMeta(meta =>
        applyDropToTreeMeta(meta, plan.draggedRootIds, null, 'after')
      )
      await win.refreshChromeState()
      if (draggingMulti) selectedIds.value = new Set()
      return
    }

    const targetTab = win.tabs.value.find(t => t.id === targetId)
    if (!targetTab) return

    let liveTabs = win.tabs.value
    const needsNativeGroupChange = plan.moveIds.some(
      id => win.tabs.value.find(t => t.id === id)?.groupId !== targetTab.groupId
    )
    if (needsNativeGroupChange) {
      await moveTabsToGroup(plan.moveIds, targetTab.groupId).catch(() => {})
      if (win.windowId.value >= 0) {
        const refreshed = await chrome.tabs
          .query({ windowId: win.windowId.value })
          .catch(() => null)
        if (refreshed) liveTabs = refreshed.sort((a, b) => a.index - b.index)
      }
    }

    const targetVirtual = win.virtualGroupMap.value[targetId] ?? null
    if (plan.moveIds.some(id => (win.virtualGroupMap.value[id] ?? null) !== targetVirtual)) {
      win.virtualGroupMap.value = await assignTabsToVirtualGroup(plan.moveIds, targetVirtual)
    }

    const rawIdx = computeRawDropIndex(liveTabs, win.treeMeta.value, targetId, position)
    await moveTabsSequentially(liveTabs, plan.moveIds, rawIdx)
    await win.mutateTreeMeta(meta =>
      applyDropToTreeMeta(meta, plan.draggedRootIds, targetId, position)
    )
    await win.refreshChromeState()
    if (draggingMulti) selectedIds.value = new Set()
  }

  async function handleDropOnPanel(e: DragEvent, targetGroupId: number | SavedPanel) {
    e.preventDefault()
    dragOverPanelKey.value = null
    deferredMultiClickTabId = null
    const payload = readTabDragData(e, null)
    endTabDrag()
    if (!payload) return

    const resolved = await resolveDropPlan(payload.tabId, payload.tabIds, null)
    if (!resolved) return
    const { isCrossWindow, draggingMulti, plan } = resolved
    const toMove = plan.moveIds

    if (isCrossWindow) {
      if (win.windowId.value < 0) win.windowId.value = await getTargetWindowId()
      if (win.windowId.value < 0) return
      await moveTabsAcrossWindows(toMove, win.windowId.value, -1)
      await win.mutateTreeMeta(meta =>
        applyDropToTreeMeta(meta, plan.draggedRootIds, null, 'after')
      )
    }

    if (typeof targetGroupId === 'number') {
      await moveTabsToGroup(toMove, targetGroupId).catch(() => {})
      win.virtualGroupMap.value = await loadVirtualGroupMap()
    } else {
      if (win.windowId.value < 0) win.windowId.value = await getTargetWindowId()
      const groupId = await moveTabsToSavedPanel(win.windowId.value, toMove, targetGroupId)
      win.virtualGroupMap.value = await loadVirtualGroupMap()
      win.activeView.value =
        groupId !== null ? { kind: 'group', groupId } : { kind: 'saved', savedId: targetGroupId.id }
    }
    if (isCrossWindow) await win.refreshChromeState()
    if (draggingMulti) selectedIds.value = new Set()
  }

  function openCreateGroupModal() {
    groupModal.value = {
      mode: 'create',
      title: '',
      color: pickNextGroupColor([
        ...win.groups.value.map(g => g.color),
        ...win.savedPanels.value.map(p => p.color),
      ]),
    }
  }

  async function submitGroupModal() {
    const m = groupModal.value
    if (!m) return
    const title = m.title.trim() || 'Group'
    groupModal.value = null

    if (m.mode === 'create') {
      if (win.windowId.value < 0) win.windowId.value = await getTargetWindowId()
      if (win.windowId.value < 0) return
      const res = await createGroupWithTab(win.windowId.value, title, m.color)
      if (res.groupId !== null) {
        win.activeView.value = { kind: 'group', groupId: res.groupId }
      } else if (res.savedPanelId) {
        win.savedPanels.value = await loadSavedPanels()
        win.virtualGroupMap.value = await loadVirtualGroupMap()
        win.activeView.value = { kind: 'saved', savedId: res.savedPanelId }
      }
      await win.refreshChromeState()
    } else if (m.mode === 'edit-native' && m.groupId !== undefined) {
      await chrome.tabGroups.update(m.groupId, { title, color: m.color }).catch(() => {})
      const oldGroup = win.groups.value.find(g => g.id === m.groupId)
      if (oldGroup) {
        const oldTitle = (oldGroup.title ?? '').trim().toLowerCase()
        const idx = win.savedPanels.value.findIndex(p => p.title.trim().toLowerCase() === oldTitle)
        if (idx !== -1) {
          win.savedPanels.value[idx] = { ...win.savedPanels.value[idx], title, color: m.color }
          await saveSavedPanels(win.savedPanels.value)
        }
      }
    } else if (m.mode === 'edit-saved' && m.savedId) {
      const next = win.savedPanels.value.map(p =>
        p.id === m.savedId ? { ...p, title, color: m.color } : p
      )
      win.savedPanels.value = next
      await saveSavedPanels(next)
    }
  }

  async function tabMenuAction(action: string, target?: number | SavedPanel) {
    const menu = tabMenu.value
    closeMenus()
    if (!menu || menu.tab.id === undefined) return
    const tab = menu.tab
    const tabId = menu.tab.id
    const targetTabs = menu.targetTabs.length ? menu.targetTabs : [tab]
    const targetIds = targetTabs
      .map(t => t.id)
      .filter((id): id is number => id !== undefined)
    if (!targetIds.length) return
    const isMulti = targetIds.length > 1

    switch (action) {
      case 'new-child': {
        const subtree = new Set(getSubtreeIds(tabId, win.tabs.value, win.treeMeta.value))
        let maxIdx = tab.index
        for (const t of win.tabs.value) {
          if (t.id !== undefined && subtree.has(t.id) && t.index > maxIdx) maxIdx = t.index
        }
        const created = await createNewTab({
          windowId: win.windowId.value,
          index: maxIdx + 1,
          openerTabId: tabId,
          active: true,
        })
        if (created.id !== undefined) {
          const childId = created.id
          if (tab.groupId !== UNGROUPED_ID) {
            await chrome.tabs.group({ tabIds: childId, groupId: tab.groupId }).catch(() => {})
          } else if (win.virtualGroupMap.value[tabId]) {
            win.virtualGroupMap.value = await assignTabsToVirtualGroup(
              [childId],
              win.virtualGroupMap.value[tabId]
            )
          }
          await win.mutateTreeMeta(meta => {
            meta[childId] = { ...meta[childId], parentId: tabId }
            if (meta[tabId]?.folded) {
              const { folded: _, ...rest } = meta[tabId]
              if (Object.keys(rest).length) meta[tabId] = rest
              else delete meta[tabId]
            }
            return meta
          })
        }
        break
      }
      case 'duplicate':
        for (const id of targetIds) {
          await chrome.tabs.duplicate(id).catch(() => {})
        }
        break
      case 'pin': {
        // Uniform state across multi-selection: pin all if any is unpinned, otherwise unpin all
        const nextPinned = targetTabs.some(t => !t.pinned)
        await Promise.allSettled(
          targetIds.map(id => chrome.tabs.update(id, { pinned: nextPinned }))
        )
        break
      }
      case 'mute': {
        const nextMuted = targetTabs.some(t => !t.mutedInfo?.muted)
        await Promise.allSettled(
          targetIds.map(id => chrome.tabs.update(id, { muted: nextMuted }))
        )
        break
      }
      case 'discard':
        await requestDiscardTabs(targetIds, win.tabs.value, win.windowId.value)
        break
      case 'indent':
        await win.mutateTreeMeta(meta => indentTabs(targetIds, activeTabList.value, meta))
        break
      case 'outdent':
        await win.mutateTreeMeta(meta => outdentTabs(targetIds, meta))
        break
      case 'move-group': {
        const plan = resolveDragSelection(win.tabs.value, win.treeMeta.value, targetIds, null)
        const allIds = plan?.moveIds ?? targetIds
        if (typeof target === 'number') {
          await moveTabsToGroup(allIds, target).catch(() => {})
          win.virtualGroupMap.value = await loadVirtualGroupMap()
        } else if (target) {
          await moveTabsToSavedPanel(win.windowId.value, allIds, target)
          win.virtualGroupMap.value = await loadVirtualGroupMap()
        }
        break
      }
      case 'move-window': {
        if (typeof target !== 'number' || target === win.windowId.value) break
        const plan = resolveDragSelection(win.tabs.value, win.treeMeta.value, targetIds, null)
        const allIds = plan?.moveIds ?? targetIds
        const rootIds = plan?.draggedRootIds ?? targetIds
        const pinnedIds = new Set(
          win.tabs.value.filter(t => t.pinned && t.id !== undefined).map(t => t.id!)
        )
        pruneFromSelection(allIds)
        await moveTabsAcrossWindows(allIds, target, -1, pinnedIds)
        if (allIds.some(id => Boolean(win.virtualGroupMap.value[id]))) {
          win.virtualGroupMap.value = await assignTabsToVirtualGroup(allIds, null)
        }
        await win.mutateTreeMeta(meta => applyDropToTreeMeta(meta, rootIds, null, 'after'))
        await win.refreshChromeState()
        break
      }
      case 'open-private': {
        const urls = targetTabs
          .map(t => (t.url || t.pendingUrl || '').trim())
          .filter(u => Boolean(u) && !u.startsWith('chrome-extension://'))
        await chrome.windows
          .create({
            url: urls.length > 1 ? urls : urls[0],
            incognito: true,
            focused: true,
          })
          .catch(() => {})
        break
      }
      case 'close-branch': {
        const branch = getSubtreeIds(tabId, win.tabs.value, win.treeMeta.value)
        const closingActive =
          win.activeTabId.value !== null && branch.includes(win.activeTabId.value)
        pruneFromSelection(branch)
        await chrome.tabs.remove(branch).catch(() => {})
        if (closingActive) win.scheduleActiveSyncAfterRemove(branch)
        break
      }
      case 'close': {
        const closingActive =
          win.activeTabId.value !== null && targetIds.includes(win.activeTabId.value)
        pruneFromSelection(targetIds)
        await chrome.tabs.remove(targetIds).catch(() => {})
        if (closingActive) win.scheduleActiveSyncAfterRemove(targetIds)
        break
      }
    }

    if (isMulti) {
      selectedIds.value = new Set()
    }
  }

  async function groupMenuAction(action: string) {
    const menu = groupMenu.value
    closeMenus()
    if (!menu) return

    const panelTabs =
      menu.kind === 'ungrouped'
        ? win.ungroupedTabs.value
        : menu.kind === 'native'
          ? (win.tabsByGroupId.value.get(menu.group.id) ?? [])
          : (win.tabsBySavedId.value.get(menu.panel.id) ?? [])

    const panelTabIds = panelTabs.map(t => t.id).filter((id): id is number => id !== undefined)
    const panelTitle =
      menu.kind === 'ungrouped'
        ? 'Ungrouped'
        : menu.kind === 'native'
          ? menu.group.title || 'Group'
          : menu.panel.title

    switch (action) {
      case 'new-tab': {
        if (win.windowId.value < 0) win.windowId.value = await getTargetWindowId()
        if (win.windowId.value < 0) return
        if (menu.kind === 'native') {
          const tab = await createNewTab({ windowId: win.windowId.value, active: true })
          if (tab.id !== undefined) {
            await chrome.tabs.group({ tabIds: tab.id, groupId: menu.group.id }).catch(() => {})
          }
        } else if (menu.kind === 'saved') {
          const res = await materializeSavedPanel(win.windowId.value, menu.panel, undefined, true)
          if (res.groupId !== null) win.activeView.value = { kind: 'group', groupId: res.groupId }
          else {
            win.virtualGroupMap.value = await loadVirtualGroupMap()
            win.activeView.value = { kind: 'saved', savedId: res.savedPanelId }
          }
        } else {
          await createNewTab({ windowId: win.windowId.value, active: true })
        }
        return
      }
      case 'new-group':
        openCreateGroupModal()
        return
      case 'edit':
        if (menu.kind === 'native') {
          groupModal.value = {
            mode: 'edit-native',
            groupId: menu.group.id,
            title: menu.group.title ?? '',
            color: menu.group.color,
          }
        } else if (menu.kind === 'saved') {
          groupModal.value = {
            mode: 'edit-saved',
            savedId: menu.panel.id,
            title: menu.panel.title,
            color: menu.panel.color,
          }
        }
        return
      case 'toggle-collapse':
        if (menu.kind === 'native') {
          await chrome.tabGroups
            .update(menu.group.id, { collapsed: !menu.group.collapsed })
            .catch(() => {})
        }
        return
      case 'expand-all':
      case 'collapse-all': {
        const fold = action === 'collapse-all'
        await win.mutateTreeMeta(meta => setAllFolded(panelTabs, meta, fold))
        return
      }
      case 'sort-title':
      case 'sort-url': {
        if (panelTabs.length < 2) return
        const startIndex = Math.min(...panelTabs.map(t => t.index))
        const orderedIds = sortPanelTabsPreservingTrees(
          panelTabs,
          win.treeMeta.value,
          action === 'sort-title' ? 'title' : 'url'
        )
        if (orderedIds.length > 1) {
          await moveTabsSequentially(win.tabs.value, orderedIds, startIndex)
          await win.refreshChromeState()
        }
        return
      }
      case 'dedupe': {
        const seen = new Set<string>()
        const dupes: number[] = []
        for (const t of panelTabs) {
          const url = t.url || t.pendingUrl
          if (!url || t.id === undefined) continue
          if (seen.has(url)) dupes.push(t.id)
          else seen.add(url)
        }
        if (dupes.length) await chrome.tabs.remove(dupes).catch(() => {})
        return
      }
      case 'mute-all': {
        const anyUnmuted = panelTabs.some(t => !t.mutedInfo?.muted)
        await Promise.allSettled(
          panelTabs
            .filter(t => t.id !== undefined)
            .map(t => chrome.tabs.update(t.id!, { muted: anyUnmuted }))
        )
        return
      }
      case 'discard': {
        const inactiveIds = panelTabs
          .filter(t => t.id !== undefined && t.id !== win.activeTabId.value && !t.discarded)
          .map(t => t.id!)
        await requestDiscardTabs(inactiveIds, win.tabs.value, win.windowId.value)
        return
      }
      case 'bookmark':
        if (panelTabs.length) await bookmarkGroupTabs(panelTitle, panelTabs)
        return
      case 'snapshot':
        await captureSnapshot()
        return
      case 'ungroup':
        if (menu.kind === 'native' && panelTabIds.length) {
          await chrome.tabs.ungroup(panelTabIds).catch(() => {})
        } else if (menu.kind === 'saved' && panelTabIds.length) {
          win.virtualGroupMap.value = await assignTabsToVirtualGroup(panelTabIds, null)
        }
        return
      case 'close-all':
        if (!panelTabIds.length) return
        if (win.settings.value.confirmCloseGroup && panelTabIds.length > 1) {
          if (!confirm(`Close all ${panelTabIds.length} tabs in "${panelTitle}"?`)) return
        }
        await chrome.tabs.remove(panelTabIds).catch(() => {})
        return
      case 'delete-panel': {
        if (menu.kind !== 'saved') return
        if (panelTabIds.length) {
          win.virtualGroupMap.value = await assignTabsToVirtualGroup(panelTabIds, null)
        }
        const next = win.savedPanels.value.filter(p => p.id !== menu.panel.id)
        win.savedPanels.value = next
        await saveSavedPanels(next)
        if (win.activeView.value.kind === 'saved' && win.activeView.value.savedId === menu.panel.id) {
          win.activeView.value = { kind: 'ungrouped' }
        }
        return
      }
    }
  }

  return {
    groupModal,
    resolveContextTargetTabs,
    listOtherOpenWindows,
    activateTab,
    handleTabClick,
    closeTab,
    handleToggleFold,
    handleToggleMute,
    handleDropTab,
    handleDropOnPanel,
    openCreateGroupModal,
    submitGroupModal,
    tabMenuAction,
    groupMenuAction,
  }
}
