<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { recordRecentBookmark, resolveBarPositions } from '@/shared/storage'
import { getTabFaviconUrl } from '@/shared/format'
import { rankSearchItems } from '@/shared/search'
import { buildTabTree } from '@/shared/tree'
import { UNGROUPED_ID } from '@/shared/groups'
import { useChromeWindow } from './composables/useChromeWindow'
import { useTabActions } from './composables/useTabActions'
import { useItemActions } from './composables/useItemActions'
import TabTreeView from './components/TabTreeView.vue'
import UnifiedSearchView from './components/UnifiedSearchView.vue'
import BookmarksView from './components/BookmarksView.vue'
import HistoryView from './components/HistoryView.vue'
import SnapshotsView from './components/SnapshotsView.vue'
import GroupModal from './components/GroupModal.vue'
import BookmarkModal from './components/BookmarkModal.vue'
import SiteFavicon from './components/SiteFavicon.vue'
import SidePanelMenus, {
  type GroupMenuPayload,
  type GroupMenuState,
  type ItemMenuPayload,
  type ItemMenuState,
  type TabMenuState,
} from './components/SidePanelMenus.vue'
import { vAutofocus } from '@/popup/autofocus'

const props = withDefaults(
  defineProps<{
    mode?: 'sidepanel' | 'popup'
  }>(),
  { mode: 'sidepanel' }
)

const isPopup = props.mode === 'popup'

const searchQuery = ref('')
const searchInputRef = ref<HTMLInputElement | null>(null)
const searchCursor = ref<number>(-1)
const viewSearchCount = ref<number>(0)
const selectedIds = ref<Set<number>>(new Set())
const lastClickedId = ref<number | null>(null)
const dragOverPanelKey = ref<string | null>(null)

const unifiedSearchViewRef = ref<InstanceType<typeof UnifiedSearchView> | null>(null)
const bookmarksViewRef = ref<InstanceType<typeof BookmarksView> | null>(null)
const historyViewRef = ref<InstanceType<typeof HistoryView> | null>(null)
const snapshotsViewRef = ref<InstanceType<typeof SnapshotsView> | null>(null)

const tabMenu = ref<TabMenuState | null>(null)
const groupMenu = ref<GroupMenuState | null>(null)
const itemMenu = ref<ItemMenuState | null>(null)

// Onboarding quick-start checklist & gesture guide drawer (persisted, side panel only)
const ONBOARDING_STORAGE_KEY = 'vberry:onboarding:v1'
interface OnboardingProgress {
  dismissed: boolean
  expanded: boolean
  steps: {
    group: boolean
    search: boolean
    snapshot: boolean
    welcome: boolean
  }
}

function loadOnboardingProgress(): OnboardingProgress {
  const fallback: OnboardingProgress = {
    dismissed: false,
    expanded: true,
    steps: { group: false, search: false, snapshot: false, welcome: false },
  }
  try {
    const raw = localStorage.getItem(ONBOARDING_STORAGE_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<OnboardingProgress>
    return {
      dismissed: Boolean(parsed.dismissed),
      expanded: parsed.expanded !== false,
      steps: {
        group: Boolean(parsed.steps?.group),
        search: Boolean(parsed.steps?.search),
        snapshot: Boolean(parsed.steps?.snapshot),
        welcome: Boolean(parsed.steps?.welcome),
      },
    }
  } catch {
    return fallback
  }
}

const onboarding = ref<OnboardingProgress>(loadOnboardingProgress())

function persistOnboarding() {
  try {
    localStorage.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify(onboarding.value))
  } catch {
    // Ignore restricted context errors
  }
}

function markOnboardingStep(step: keyof OnboardingProgress['steps']) {
  if (isPopup || onboarding.value.steps[step]) return
  onboarding.value = {
    ...onboarding.value,
    steps: { ...onboarding.value.steps, [step]: true },
  }
  persistOnboarding()
}

function dismissOnboarding() {
  onboarding.value = { ...onboarding.value, dismissed: true }
  persistOnboarding()
}

function toggleOnboardingExpanded() {
  onboarding.value = { ...onboarding.value, expanded: !onboarding.value.expanded }
  persistOnboarding()
}

const onboardingCompletedCount = computed(() => {
  const s = onboarding.value.steps
  return Number(s.group) + Number(s.search) + Number(s.snapshot) + Number(s.welcome)
})

const showOnboardingCard = computed(() => !isPopup && !onboarding.value.dismissed)

async function focusSearchBox() {
  await nextTick()
  searchInputRef.value?.focus({ preventScroll: true })
}

function clearSearchBox() {
  searchQuery.value = ''
  searchCursor.value = -1
  void focusSearchBox()
}

function clearSelection() {
  selectedIds.value = new Set()
}

let tabMenuSeq = 0

function closeMenus() {
  tabMenuSeq++
  tabMenu.value = null
  groupMenu.value = null
  itemMenu.value = null
}

const win = useChromeWindow({
  mode: props.mode,
  onCommand(command) {
    if (!isPopup && command === 'new_tab_in_panel') {
      void win.openNewTabInActiveView()
    }
  },
  onTabActivatedReset(tabId) {
    lastClickedId.value = tabId
    selectedIds.value = new Set()
  },
  onTabRemovedCleanup(tabId) {
    if (selectedIds.value.has(tabId)) {
      const next = new Set(selectedIds.value)
      next.delete(tabId)
      selectedIds.value = next
    }
  },
  onViewChanged() {
    selectedIds.value = new Set()
    if (win.settings.value.clearSearchOnPanelSwitch) {
      searchQuery.value = ''
    }
    searchCursor.value =
      win.settings.value.autoHighlightSearchMatch && searchQuery.value.trim() ? 0 : -1
    if (isPopup && win.settings.value.focusSearchOnPanelSwitch) {
      void focusSearchBox()
    }
  },
})

const {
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
  selectView,
  openNewTabInActiveView,
} = win

const activeTabList = computed(() => {
  const q = searchQuery.value.trim()
  const view = activeView.value

  let panelList: chrome.tabs.Tab[] = []
  if (view.kind === 'ungrouped') {
    panelList = ungroupedTabs.value
  } else if (view.kind === 'group') {
    panelList = tabsByGroupId.value.get(view.groupId) ?? []
  } else if (view.kind === 'saved') {
    panelList = tabsBySavedId.value.get(view.savedId) ?? []
  }

  if (q) {
    const pool = settings.value.searchAllGroups
      ? tabs.value.filter(t => !t.pinned)
      : panelList
    const ranked = rankSearchItems(pool, q, t => ({
      title: t.title,
      url: t.url || t.pendingUrl,
      tieBreaker: (t.id === activeTabId.value ? 1e12 : 0) + (t.lastAccessed ?? 0),
    }))
    return buildTabTree(ranked, {}, activeTabId.value)
  }

  return buildTabTree(panelList, treeMeta.value, activeTabId.value)
})

const visibleTabNodes = computed(() => activeTabList.value.filter(n => !n.hidden))

const isTabView = computed(() => {
  const kind = activeView.value.kind
  return kind === 'ungrouped' || kind === 'group' || kind === 'saved'
})

const barPositions = computed(() => resolveBarPositions(settings.value))
const effectiveDockPos = computed(() => barPositions.value.dockPos)
const effectiveGroupsPos = computed(() => barPositions.value.groupsPos)

const filterMatchCount = computed<number | null>(() => {
  if (!searchQuery.value.trim() || activeView.value.kind === 'snapshots') return null
  return isTabView.value ? visibleTabNodes.value.length : viewSearchCount.value
})

const highlightedTabId = computed<number | null>(() => {
  if (searchCursor.value < 0 || !isTabView.value) return null
  const list = visibleTabNodes.value
  if (!list.length) return null
  const idx = Math.min(searchCursor.value, list.length - 1)
  return list[idx]?.id ?? null
})

const searchPlaceholder = computed(() => {
  const kind = activeView.value.kind
  if (kind === 'search') {
    const parts: string[] = []
    if (settings.value.unifiedSearchTabs) parts.push('tabs')
    if (settings.value.unifiedSearchBookmarks) parts.push('bookmarks')
    if (settings.value.unifiedSearchHistory) parts.push('history')
    return parts.length ? `Jump to ${parts.join(', ')}…` : 'Search…'
  }
  if (kind === 'bookmarks') return 'Filter bookmarks…'
  if (kind === 'history') return 'Search history…'
  return settings.value.searchAllGroups ? 'Filter all tabs…' : 'Filter group tabs…'
})

const {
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
} = useTabActions({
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
})

const {
  bookmarkModal,
  bookmarkModalFolders,
  activeTabForBookmark,
  openAddBookmarkModal,
  openAddFolderModal,
  openEditBookmarkModal,
  bookmarkActiveTabInFolder,
  submitBookmarkModal,
  itemMenuAction,
} = useItemActions({
  win,
  isPopup,
  searchQuery,
  searchCursor,
  itemMenu,
  closeMenus,
  bookmarksViewRef,
  historyViewRef,
  snapshotsViewRef,
  unifiedSearchViewRef,
})

watch(searchQuery, q => {
  searchCursor.value = settings.value.autoHighlightSearchMatch && q.trim() ? 0 : -1
  if (q.trim()) markOnboardingStep('search')
})

watch(
  () => activeView.value.kind,
  kind => {
    if (kind === 'group' || kind === 'saved') markOnboardingStep('group')
    if (kind === 'search') markOnboardingStep('search')
    if (kind === 'snapshots') markOnboardingStep('snapshot')
  }
)

watch(
  () => groups.value.length + savedPanels.value.length,
  count => {
    if (count > 0) markOnboardingStep('group')
  },
  { immediate: true }
)

watch(
  () => visibleTabNodes.value.length,
  len => {
    if (isTabView.value && searchCursor.value >= len) {
      searchCursor.value = len - 1
    }
  }
)

function getSearchableCount(): number {
  const view = activeView.value
  if (view.kind === 'search') return unifiedSearchViewRef.value?.getResultCount() ?? 0
  if (view.kind === 'bookmarks') return bookmarksViewRef.value?.getResultCount() ?? 0
  if (view.kind === 'history') return historyViewRef.value?.getResultCount() ?? 0
  if (view.kind === 'snapshots') return 0
  return visibleTabNodes.value.length
}

function moveSearchCursor(delta: 1 | -1) {
  const count = getSearchableCount()
  if (count <= 0) {
    searchCursor.value = -1
    return
  }
  if (searchCursor.value < 0) {
    searchCursor.value = delta > 0 ? 0 : count - 1
    return
  }
  searchCursor.value = (searchCursor.value + delta + count) % count
}

async function openUrlFromSearchView(url: string, background: boolean) {
  await openNewTabInActiveView(url, background)
  if (isPopup && !background) window.close()
}

async function openBookmarkUrl(url: string, background: boolean) {
  await recordRecentBookmark(url)
  await openUrlFromSearchView(url, background)
}

async function focusAndActivateTab(tabId: number) {
  win.markTabActive(tabId)
  await chrome.tabs.update(tabId, { active: true }).catch(() => {})
  if (isPopup) window.close()
}

async function activateSearchSelection() {
  const count = getSearchableCount()
  if (count <= 0) return
  const idx = searchCursor.value < 0 ? 0 : Math.min(searchCursor.value, count - 1)
  const view = activeView.value
  const clearAfter = () => {
    if (settings.value.clearSearchOnSelect) {
      searchQuery.value = ''
      searchCursor.value = -1
    }
  }

  if (view.kind === 'search') {
    const activated = unifiedSearchViewRef.value?.activateIndex(idx)
    if (!activated) return
    clearAfter()
    if (activated.kind === 'tab') await focusAndActivateTab(activated.tabId)
    return
  }

  if (view.kind === 'bookmarks') {
    if (bookmarksViewRef.value?.activateIndex(idx)) clearAfter()
    return
  }

  if (view.kind === 'history') {
    if (historyViewRef.value?.activateIndex(idx)) clearAfter()
    return
  }

  if (view.kind !== 'snapshots') {
    const node = visibleTabNodes.value[idx]
    if (node) {
      clearAfter()
      await focusAndActivateTab(node.id)
    }
  }
}

function closeSelectedTabsByKey(e: KeyboardEvent): boolean {
  if (!isTabView.value || e.ctrlKey || e.metaKey || e.altKey) return false
  if (highlightedTabId.value !== null) {
    e.preventDefault()
    void closeTab(highlightedTabId.value)
    return true
  }
  if (selectedIds.value.size === 1) {
    e.preventDefault()
    void closeTab([...selectedIds.value][0])
    return true
  }
  return false
}

function onSearchKeyDown(e: KeyboardEvent) {
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    moveSearchCursor(1)
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    moveSearchCursor(-1)
  } else if (e.key === 'Enter') {
    if (searchCursor.value >= 0 || searchQuery.value.trim()) {
      e.preventDefault()
      void activateSearchSelection()
    }
  } else if (isPopup && e.key === 'Backspace' && !searchQuery.value) {
    closeSelectedTabsByKey(e)
  } else if (e.key === 'Escape') {
    if (searchQuery.value) {
      e.preventDefault()
      searchQuery.value = ''
      searchCursor.value = -1
    } else if (isPopup) {
      e.preventDefault()
      window.close()
    }
  }
}

async function openTabContextMenu(tab: chrome.tabs.Tab, e: MouseEvent) {
  closeMenus()
  const seq = tabMenuSeq
  const targetTabs = resolveContextTargetTabs(tab)
  const x = e.clientX
  const y = e.clientY
  const otherWindows = await listOtherOpenWindows(Boolean(tab.incognito))
  if (seq !== tabMenuSeq) return
  tabMenu.value = { tab, targetTabs, otherWindows, x, y }
}

async function openSelectionBatchMenu(e: MouseEvent) {
  const firstSelected = activeTabList.value.find(n => selectedIds.value.has(n.id))?.tab
  if (!firstSelected) return
  closeMenus()
  const seq = tabMenuSeq
  const targetTabs = resolveContextTargetTabs(firstSelected)
  const rect = (e.currentTarget as HTMLElement | null)?.getBoundingClientRect()
  const x = rect ? rect.left : e.clientX
  const y = rect ? rect.bottom + 4 : e.clientY
  const otherWindows = await listOtherOpenWindows(Boolean(firstSelected.incognito))
  if (seq !== tabMenuSeq) return
  tabMenu.value = { tab: firstSelected, targetTabs, otherWindows, x, y }
}

function openGroupContextMenu(menu: GroupMenuPayload, e: MouseEvent) {
  closeMenus()
  groupMenu.value = { ...menu, x: e.clientX, y: e.clientY }
}

function openActivePanelContextMenu(e: MouseEvent) {
  const view = activeView.value
  if (view.kind === 'ungrouped') {
    openGroupContextMenu({ kind: 'ungrouped' }, e)
  } else if (view.kind === 'group') {
    const g = groups.value.find(x => x.id === view.groupId)
    if (g) openGroupContextMenu({ kind: 'native', group: g }, e)
  } else if (view.kind === 'saved') {
    const p = savedPanels.value.find(x => x.id === view.savedId)
    if (p) openGroupContextMenu({ kind: 'saved', panel: p }, e)
  }
}

function openItemContextMenu(payload: ItemMenuPayload, e: MouseEvent) {
  closeMenus()
  itemMenu.value = { ...payload, x: e.clientX, y: e.clientY }
}

function openOptions() {
  void chrome.runtime.openOptionsPage()
}

function openWelcomeGuide() {
  markOnboardingStep('welcome')
  void chrome.tabs
    .create({ url: chrome.runtime.getURL('welcome.html'), active: true })
    .catch(() => {})
}

function triggerChecklistGroup() {
  if (groups.value.length > 0) {
    selectView({ kind: 'group', groupId: groups.value[0].id })
    markOnboardingStep('group')
  } else {
    openCreateGroupModal()
  }
}

function triggerChecklistSearch() {
  if (settings.value.unifiedSearch && !settings.value.hideUnifiedSearchInSidePanel) {
    selectView({ kind: 'search' })
  }
  markOnboardingStep('search')
  void focusSearchBox()
}

function triggerChecklistSnapshot() {
  selectView({ kind: 'snapshots' })
  markOnboardingStep('snapshot')
}

const onboardingStepItems: ReadonlyArray<{
  key: keyof OnboardingProgress['steps']
  label: string
  action: () => void
}> = [
  { key: 'group', label: 'Create a tab group workspace', action: triggerChecklistGroup },
  { key: 'search', label: 'Try Quick Search or filter tabs', action: triggerChecklistSearch },
  { key: 'snapshot', label: 'Save a workspace snapshot', action: triggerChecklistSnapshot },
  { key: 'welcome', label: 'Set shortcuts in Setup Guide', action: openWelcomeGuide },
]

function onKeyDown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    const hadOverlay = Boolean(
      tabMenu.value ||
        groupMenu.value ||
        itemMenu.value ||
        groupModal.value ||
        bookmarkModal.value
    )
    closeMenus()
    if (bookmarkModal.value) bookmarkModal.value = null
    if (groupModal.value) groupModal.value = null
    if (!hadOverlay && selectedIds.value.size > 0) {
      e.preventDefault()
      selectedIds.value = new Set()
      return
    }
    if (isPopup && !hadOverlay && !searchQuery.value) {
      e.preventDefault()
      window.close()
    }
    return
  }

  const target = e.target as HTMLElement | null
  const inInput = Boolean(target?.closest('input, textarea, select'))

  if (
    !inInput &&
    !tabMenu.value &&
    !groupMenu.value &&
    !itemMenu.value &&
    !groupModal.value &&
    !bookmarkModal.value &&
    activeView.value.kind !== 'snapshots'
  ) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      moveSearchCursor(1)
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      moveSearchCursor(-1)
      return
    }
    if (isPopup && e.key === 'Backspace' && closeSelectedTabsByKey(e)) {
      return
    }
    if (
      e.key === 'Enter' &&
      searchCursor.value >= 0 &&
      !target?.closest('button, a, [role="menuitem"]')
    ) {
      e.preventDefault()
      void activateSearchSelection()
      return
    }
    if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault()
      void focusSearchBox()
      return
    }
  }

  if (
    (e.key === 'f' || e.key === 'k') &&
    (e.ctrlKey || e.metaKey) &&
    activeView.value.kind !== 'snapshots'
  ) {
    e.preventDefault()
    void focusSearchBox()
  }
}

onMounted(() => {
  window.addEventListener('click', closeMenus)
  window.addEventListener('blur', closeMenus)
  window.addEventListener('keydown', onKeyDown)
  document.addEventListener('visibilitychange', closeMenus)
})

onUnmounted(() => {
  window.removeEventListener('click', closeMenus)
  window.removeEventListener('blur', closeMenus)
  window.removeEventListener('keydown', onKeyDown)
  document.removeEventListener('visibilitychange', closeMenus)
})
</script>

<template>
  <div class="shell-host">
    <div
      class="shell"
      :class="{ 'is-popup': isPopup }"
      :data-dock-pos="isPopup ? 'popup' : effectiveDockPos"
      :data-groups-pos="isPopup ? 'popup' : effectiveGroupsPos"
      :data-dock-combined="!isPopup && settings.combinePanelsAndGroups ? 'true' : 'false'"
      :data-search-pos="isPopup ? 'top' : settings.searchBarPosition"
      :data-dock-compact="!isPopup && settings.panelBarSize < 42 ? 'true' : 'false'"
    >
      <!-- Workspace Group Shelf (Affordance folder-tab keys) -->
      <header class="panel-bar" aria-label="Tab workspaces">
        <div class="panel-strip">
          <button
            type="button"
            class="panel-pill"
            :class="{
              active: activeView.kind === 'ungrouped',
              'drag-over': dragOverPanelKey === 'ungrouped',
            }"
            :aria-current="activeView.kind === 'ungrouped' ? 'page' : undefined"
            style="--pill-color: var(--accent)"
            title="Ungrouped Tabs (Right-click for panel actions, drop tabs here to ungroup)"
            @click="selectView({ kind: 'ungrouped' })"
            @contextmenu.prevent="openGroupContextMenu({ kind: 'ungrouped' }, $event)"
            @dragover.prevent="dragOverPanelKey = 'ungrouped'"
            @dragleave="dragOverPanelKey = null"
            @drop="handleDropOnPanel($event, UNGROUPED_ID)"
          >
            <span class="pill-swatch" aria-hidden="true" />
            <span class="pill-label">Tabs</span>
            <span v-if="settings.showTabCounts" class="pill-count">{{ ungroupedTabs.length }}</span>
          </button>

          <button
            v-for="g in groups"
            :key="g.id"
            type="button"
            class="panel-pill"
            :class="{
              active: activeView.kind === 'group' && activeView.groupId === g.id,
              'drag-over': dragOverPanelKey === `g_${g.id}`,
            }"
            :aria-current="
              activeView.kind === 'group' && activeView.groupId === g.id ? 'page' : undefined
            "
            :style="{ '--pill-color': `var(--grp-${g.color})` }"
            :title="`${g.title || 'Group'} (Right-click for group actions, drop tabs here to move)`"
            @click="selectView({ kind: 'group', groupId: g.id })"
            @contextmenu.prevent="openGroupContextMenu({ kind: 'native', group: g }, $event)"
            @dragover.prevent="dragOverPanelKey = `g_${g.id}`"
            @dragleave="dragOverPanelKey = null"
            @drop="handleDropOnPanel($event, g.id)"
          >
            <span class="pill-swatch" aria-hidden="true" />
            <span class="pill-label">{{ g.title || 'Group' }}</span>
            <span v-if="settings.showTabCounts" class="pill-count">
              {{ tabsByGroupId.get(g.id)?.length ?? 0 }}
            </span>
          </button>

          <button
            v-for="sp in unmaterializedSavedPanels"
            :key="sp.id"
            type="button"
            class="panel-pill"
            :class="{
              active: activeView.kind === 'saved' && activeView.savedId === sp.id,
              'saved-empty': (tabsBySavedId.get(sp.id)?.length ?? 0) === 0,
              'drag-over': dragOverPanelKey === `s_${sp.id}`,
            }"
            :aria-current="
              activeView.kind === 'saved' && activeView.savedId === sp.id ? 'page' : undefined
            "
            :style="{ '--pill-color': `var(--grp-${sp.color})` }"
            :title="`${sp.title} (Right-click for group actions, drop tabs here to move)`"
            @click="selectView({ kind: 'saved', savedId: sp.id })"
            @contextmenu.prevent="openGroupContextMenu({ kind: 'saved', panel: sp }, $event)"
            @dragover.prevent="dragOverPanelKey = `s_${sp.id}`"
            @dragleave="dragOverPanelKey = null"
            @drop="handleDropOnPanel($event, sp)"
          >
            <span class="pill-swatch" aria-hidden="true" />
            <span class="pill-label">{{ sp.title }}</span>
            <span
              v-if="settings.showTabCounts && (tabsBySavedId.get(sp.id)?.length ?? 0) > 0"
              class="pill-count"
            >
              {{ tabsBySavedId.get(sp.id)?.length }}
            </span>
          </button>

          <button
            type="button"
            class="add-group-slot"
            title="New Tab Group"
            aria-label="New Tab Group"
            @click="openCreateGroupModal"
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path
                d="M8 3v10M3 8h10"
                fill="none"
                stroke="currentColor"
                stroke-width="1.7"
                stroke-linecap="round"
              />
            </svg>
          </button>
        </div>
      </header>

      <!-- Recessed Search Well -->
      <form
        v-if="activeView.kind !== 'snapshots'"
        role="search"
        class="search-bar"
        @submit.prevent
      >
        <div class="search-field">
          <svg class="search-glyph" viewBox="0 0 16 16" aria-hidden="true">
            <circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" stroke-width="1.6" />
            <path
              d="m10.5 10.5 3.2 3.2"
              fill="none"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linecap="round"
            />
          </svg>
          <input
            id="vberry-search"
            ref="searchInputRef"
            v-model="searchQuery"
            v-autofocus="isPopup"
            class="search-input"
            :class="{ 'has-count': filterMatchCount !== null }"
            type="search"
            name="searchText"
            autocomplete="off"
            :placeholder="searchPlaceholder"
            :aria-label="searchPlaceholder"
            @keydown="onSearchKeyDown"
          />
          <span v-if="filterMatchCount !== null" class="match-pill" aria-live="polite">
            {{ filterMatchCount }}
          </span>
          <button
            v-if="searchQuery"
            type="button"
            tabindex="-1"
            class="search-clear"
            title="Clear search (Esc)"
            aria-label="Clear search"
            @mousedown.prevent
            @click="clearSearchBox"
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path
                d="M4.5 4.5l7 7m0-7-7 7"
                fill="none"
                stroke="currentColor"
                stroke-width="1.75"
                stroke-linecap="round"
              />
            </svg>
          </button>
          <kbd v-else-if="isPopup" class="search-esc-hint" aria-hidden="true">Esc</kbd>
        </div>
      </form>

      <!-- Dismissible Interactive Quick-Start Checklist (Onboarding + Affordance Tactile Card) -->
      <section
        v-if="showOnboardingCard && isTabView && !searchQuery.trim()"
        class="onboarding-card"
        aria-label="Getting started checklist"
      >
        <div class="ob-head">
          <button
            type="button"
            class="ob-toggle"
            :aria-expanded="onboarding.expanded"
            @click="toggleOnboardingExpanded"
          >
            <span class="ob-icon" :class="{ done: onboardingCompletedCount === 4 }">
              <svg v-if="onboardingCompletedCount === 4" viewBox="0 0 16 16" aria-hidden="true">
                <path
                  d="m3.5 8.2 3 3 6-6.2"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.9"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              <svg v-else viewBox="0 0 16 16" aria-hidden="true">
                <circle cx="8" cy="8" r="5.8" fill="none" stroke="currentColor" stroke-width="1.5" />
                <polygon points="10.7,5.3 9,9 5.3,10.7 7,7" fill="currentColor" />
              </svg>
            </span>
            <span class="ob-title">
              {{ onboardingCompletedCount === 4 ? 'All set up' : 'Quick start' }}
            </span>
            <span class="ob-count">{{ onboardingCompletedCount }}/4</span>
            <svg
              class="ob-chevron"
              :class="{ collapsed: !onboarding.expanded }"
              viewBox="0 0 12 12"
              aria-hidden="true"
            >
              <path
                d="M3 4.5 6 7.5 9 4.5"
                fill="none"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </button>
          <button
            type="button"
            class="ob-dismiss"
            :class="{ complete: onboardingCompletedCount === 4 }"
            title="Hide quick-start checklist"
            @click="dismissOnboarding"
          >
            {{ onboardingCompletedCount === 4 ? 'Done' : 'Hide' }}
          </button>
        </div>

        <div class="ob-progress" aria-hidden="true">
          <span
            class="ob-progress-fill"
            :class="{ done: onboardingCompletedCount === 4 }"
            :style="{ width: `${(onboardingCompletedCount / 4) * 100}%` }"
          />
        </div>

        <div v-if="onboarding.expanded" class="ob-steps">
          <button
            v-for="item in onboardingStepItems"
            :key="item.key"
            type="button"
            class="ob-step"
            :class="{ done: onboarding.steps[item.key] }"
            @click="item.action()"
          >
            <span class="ob-check">
              <svg v-if="onboarding.steps[item.key]" viewBox="0 0 12 12" aria-hidden="true">
                <path
                  d="m2.5 6.2 2.3 2.3 4.7-5"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.9"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            </span>
            <span class="ob-step-text">{{ item.label }}</span>
          </button>
        </div>
      </section>

      <!-- Multi-selection Kinetic Action Bar -->
      <div v-if="selectedIds.size > 1 && isTabView" class="selection-bar" role="region" aria-label="Selected tab actions">
        <span class="sel-count">{{ selectedIds.size }} selected</span>
        <div class="sel-actions">
          <button
            type="button"
            class="sel-action"
            aria-haspopup="menu"
            @click.stop="openSelectionBatchMenu($event)"
          >
            Actions
          </button>
          <button type="button" class="sel-clear" @click="clearSelection">Clear</button>
        </div>
      </div>

      <!-- Pinned Tabs Tray -->
      <div v-if="pinnedTabs.length && isTabView" class="pinned-strip" aria-label="Pinned tabs">
        <button
          v-for="pt in pinnedTabs"
          :key="pt.id"
          type="button"
          class="pinned-tile"
          :class="{ active: pt.id === activeTabId, discarded: pt.discarded, audible: pt.audible }"
          :title="pt.title || pt.url"
          :aria-label="pt.title || pt.url || 'Pinned tab'"
          :aria-current="pt.id === activeTabId ? 'page' : undefined"
          @mousedown.left="pt.id !== undefined && activateTab(pt.id, $event)"
          @keydown.enter.prevent="pt.id !== undefined && activateTab(pt.id)"
          @keydown.space.prevent="pt.id !== undefined && activateTab(pt.id)"
          @auxclick.middle.prevent="pt.id !== undefined && closeTab(pt.id)"
          @contextmenu.prevent="openTabContextMenu(pt, $event)"
        >
          <SiteFavicon class="pinned-fav" :src="getTabFaviconUrl(pt)" />
          <span
            v-if="pt.audible && !pt.mutedInfo?.muted"
            class="pinned-audio"
            title="Playing audio"
          />
        </button>
      </div>

      <!-- Main View Stage -->
      <div class="view-body">
        <UnifiedSearchView
          v-if="activeView.kind === 'search'"
          ref="unifiedSearchViewRef"
          :query="searchQuery"
          :active-index="searchCursor"
          :active-tab-id="activeTabId"
          :tabs="tabs"
          :groups="groups"
          :saved-panels="savedPanels"
          :virtual-group-map="virtualGroupMap"
          :settings="settings"
          @activate-tab="activateTab"
          @open-bookmark-url="(url, bg) => openBookmarkUrl(url, bg)"
          @open-history-url="(url, bg) => openUrlFromSearchView(url, bg)"
          @tab-context-menu="openTabContextMenu"
          @bookmark-context-menu="
            (node, e) => openItemContextMenu({ kind: 'bookmark', node, fromSearch: false }, e)
          "
          @history-context-menu="(item, e) => openItemContextMenu({ kind: 'history', item }, e)"
          @result-count="c => (viewSearchCount = c)"
        />
        <BookmarksView
          v-else-if="activeView.kind === 'bookmarks'"
          ref="bookmarksViewRef"
          :query="searchQuery"
          :active-index="searchCursor"
          :can-bookmark-active-tab="Boolean(activeTabForBookmark?.url)"
          @open-url="(url, bg) => openBookmarkUrl(url, bg)"
          @context-menu="
            (node, e) =>
              openItemContextMenu(
                { kind: 'bookmark', node, fromSearch: Boolean(searchQuery.trim()) },
                e
              )
          "
          @panel-context-menu="e => openItemContextMenu({ kind: 'bookmark-panel' }, e)"
          @add-bookmark="parentId => openAddBookmarkModal(parentId)"
          @add-folder="parentId => openAddFolderModal(parentId)"
          @bookmark-active-tab="parentId => bookmarkActiveTabInFolder(parentId)"
          @edit-bookmark="node => openEditBookmarkModal(node)"
          @result-count="c => (viewSearchCount = c)"
        />
        <HistoryView
          v-else-if="activeView.kind === 'history'"
          ref="historyViewRef"
          :query="searchQuery"
          :active-index="searchCursor"
          :history-days="settings.historyDays"
          @open-url="(url, bg) => openUrlFromSearchView(url, bg)"
          @context-menu="(item, e) => openItemContextMenu({ kind: 'history', item }, e)"
          @session-context-menu="(session, e) => openItemContextMenu({ kind: 'session', session }, e)"
          @result-count="c => (viewSearchCount = c)"
        />
        <SnapshotsView
          v-else-if="activeView.kind === 'snapshots'"
          ref="snapshotsViewRef"
          @context-menu="(target, e) => openItemContextMenu(target, e)"
        />
        <TabTreeView
          v-else
          :nodes="activeTabList"
          :active-tab-id="activeTabId"
          :selected-ids="selectedIds"
          :highlighted-id="highlightedTabId"
          :group-title="activeGroupTitle"
          :is-saved-empty="activeView.kind === 'saved' && activeTabList.length === 0"
          :is-filtering="Boolean(searchQuery.trim())"
          @activate="activateTab"
          @tab-click="handleTabClick"
          @close="closeTab"
          @toggle-fold="handleToggleFold"
          @toggle-mute="handleToggleMute"
          @new-tab="openNewTabInActiveView()"
          @clear-search="clearSearchBox"
          @context-menu="openTabContextMenu"
          @panel-context-menu="openActivePanelContextMenu"
          @drop-tab="handleDropTab"
        />
      </div>

      <!-- Tactile Adaptive Instrument Dock (Bottom on <380px Side Panel, Inline Top on >=380px / Popup) -->
      <nav class="tool-dock" aria-label="Workspace lenses and settings">
        <div class="dock-lenses">
          <button
            v-if="settings.unifiedSearch && (isPopup || !settings.hideUnifiedSearchInSidePanel)"
            type="button"
            class="dock-btn"
            :class="{ active: activeView.kind === 'search' }"
            :aria-current="activeView.kind === 'search' ? 'page' : undefined"
            title="Unified Search"
            aria-label="Unified Search"
            @click="selectView({ kind: 'search' })"
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <circle cx="7" cy="7" r="4.8" fill="none" stroke="currentColor" stroke-width="1.6" />
              <path
                d="m10.7 10.7 3.4 3.4"
                fill="none"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linecap="round"
              />
            </svg>
            <span class="dock-label">Search</span>
          </button>
          <button
            v-if="settings.showBookmarksPanel"
            type="button"
            class="dock-btn"
            :class="{ active: activeView.kind === 'bookmarks' }"
            :aria-current="activeView.kind === 'bookmarks' ? 'page' : undefined"
            title="Bookmarks"
            aria-label="Bookmarks"
            @click="selectView({ kind: 'bookmarks' })"
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path
                d="M4.2 2.2h7.6a1 1 0 0 1 1 1v10.6L8 11.1l-4.8 2.7V3.2a1 1 0 0 1 1-1Z"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linejoin="round"
              />
            </svg>
            <span class="dock-label">Saved</span>
          </button>
          <button
            v-if="settings.showHistoryPanel"
            type="button"
            class="dock-btn"
            :class="{ active: activeView.kind === 'history' }"
            :aria-current="activeView.kind === 'history' ? 'page' : undefined"
            title="History & Recently Closed"
            aria-label="History"
            @click="selectView({ kind: 'history' })"
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.6" />
              <path
                d="M8 4.2v4l2.8 1.8"
                fill="none"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            <span class="dock-label">History</span>
          </button>
          <button
            v-if="settings.showSnapshotsPanel"
            type="button"
            class="dock-btn"
            :class="{ active: activeView.kind === 'snapshots' }"
            :aria-current="activeView.kind === 'snapshots' ? 'page' : undefined"
            title="Snapshots"
            aria-label="Snapshots"
            @click="selectView({ kind: 'snapshots' })"
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <rect
                x="1.5"
                y="3.5"
                width="13"
                height="10"
                rx="2"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
              />
              <path
                d="M5.5 3.5 6.6 1.8h2.8l1.1 1.7"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linejoin="round"
              />
              <circle cx="8" cy="8.5" r="2.4" fill="none" stroke="currentColor" stroke-width="1.5" />
            </svg>
            <span class="dock-label">Snaps</span>
          </button>
        </div>

        <div class="dock-utilities">
          <button
            type="button"
            class="dock-btn dock-util"
            title="VBerry Preferences & Sidebery Import"
            aria-label="Open preferences"
            @click="openOptions"
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path
                d="M6.7 1.4h2.6l.4 1.8a5.2 5.2 0 0 1 1.3.7l1.7-.6 1.3 2.2-1.3 1.2c.1.4.1.9 0 1.4l1.3 1.2-1.3 2.2-1.7-.6a5.2 5.2 0 0 1-1.3.7l-.4 1.8H6.7l-.4-1.8a5.2 5.2 0 0 1-1.3-.7l-1.7.6L2 9.3l1.3-1.2a4.6 4.6 0 0 1 0-1.4L2 5.5l1.3-2.2 1.7.6a5.2 5.2 0 0 1 1.3-.7Z"
                fill="none"
                stroke="currentColor"
                stroke-width="1.4"
                stroke-linejoin="round"
              />
              <circle cx="8" cy="7.4" r="2.1" fill="none" stroke="currentColor" stroke-width="1.5" />
            </svg>
            <span class="dock-label">Settings</span>
          </button>
        </div>
      </nav>

      <GroupModal
        :modal="groupModal"
        @close="groupModal = null"
        @submit="submitGroupModal"
        @update:title="v => groupModal && (groupModal.title = v)"
        @update:color="v => groupModal && (groupModal.color = v)"
      />

      <BookmarkModal
        :modal="bookmarkModal"
        :folders="bookmarkModalFolders"
        :active-tab="activeTabForBookmark"
        @close="bookmarkModal = null"
        @submit="submitBookmarkModal"
        @update:title="v => bookmarkModal && (bookmarkModal.title = v)"
        @update:url="v => bookmarkModal && (bookmarkModal.url = v)"
        @update:parent-id="v => bookmarkModal && (bookmarkModal.parentId = v)"
      />

      <SidePanelMenus
        :tab-menu="tabMenu"
        :group-menu="groupMenu"
        :item-menu="itemMenu"
        :groups="groups"
        :unmaterialized-saved-panels="unmaterializedSavedPanels"
        @tab-action="tabMenuAction"
        @group-action="groupMenuAction"
        @item-action="itemMenuAction"
      />

      <footer v-if="isPopup" class="popup-tip">
        <span><kbd>Tab</kbd> controls</span>
        <span><kbd>↑</kbd><kbd>↓</kbd> {{ isTabView ? 'select tab' : 'select result' }}</span>
        <span><kbd>↵</kbd> open</span>
        <span v-if="isTabView"><kbd>⌫</kbd> close tab</span>
        <span><kbd>Esc</kbd> dismiss</span>
      </footer>
    </div>
  </div>
</template>

<style scoped>
/* ============================================================================
   VBERRY SHELL ARCHITECTURE
   Affordance physical planes + Responsive container queries + Onboarding guide
   ============================================================================ */
.shell-host {
  container-type: inline-size;
  container-name: vberry-shell;
  width: 100%;
  height: 100vh;
  overflow: hidden;
  background: var(--bg);
}

.shell {
  display: grid;
  height: 100%;
  overflow: hidden;
  background: var(--bg);
}

/* 6-column x 10-row orthogonal grid for side panel so every bar position combo works cleanly */
.shell:not(.is-popup) {
  grid-template-columns: auto auto minmax(0, 1fr) auto auto auto;
  grid-template-rows: auto auto auto auto auto auto minmax(0, 1fr) auto auto auto;
}

/* Workspace Group Shelf */
.panel-bar {
  grid-area: groups;
  display: flex;
  align-items: center;
  min-width: 0;
  min-height: 0;
  padding: 5px 8px;
  border-bottom: 1px solid var(--border);
  background: var(--bg-subtle);
  box-shadow: inset 0 -1px 0 var(--bevel-bottom);
}

.panel-strip {
  display: flex;
  align-items: center;
  gap: 5px;
  overflow-x: auto;
  flex: 1;
  min-width: 0;
  height: 100%;
  padding: 1px 0;
  scrollbar-width: none;
}

.panel-strip::-webkit-scrollbar {
  display: none;
}

/* Physical folder-tab switch with kinetic snap transitions */
.panel-pill {
  --pill-color: var(--accent);
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: clamp(22px, calc(100% - 2px), 44px);
  padding: 0 9px 0 7px;
  border: 1px solid var(--border);
  border-radius: var(--r-sm);
  background: color-mix(in srgb, var(--surface) 58%, var(--bg));
  color: var(--text-muted);
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
  font-size: 12px;
  font-weight: 500;
  box-shadow: inset 0 1px 0 var(--bevel-top);
  transition:
    background-color var(--dur-instant) var(--ease-snap),
    border-color var(--dur-instant) var(--ease-snap),
    color var(--dur-instant) var(--ease-snap),
    box-shadow var(--dur-instant) var(--ease-snap),
    transform var(--dur-instant) var(--ease-snap);
}

.pill-swatch {
  width: 3.5px;
  height: 13px;
  border-radius: var(--r-pill);
  background: var(--pill-color);
  flex-shrink: 0;
  opacity: 0.72;
  transition:
    opacity var(--dur-fast) var(--ease-snap),
    height var(--dur-fast) var(--ease-snap);
}

.panel-pill:hover {
  border-color: color-mix(in srgb, var(--pill-color) 65%, var(--border-strong));
  background: var(--surface);
  color: var(--text);
  box-shadow: var(--raise-shadow);
}

.panel-pill:hover .pill-swatch {
  opacity: 1;
}

.panel-pill:active {
  transform: translateY(1px) scale(0.98);
  box-shadow: var(--press-shadow);
}

.panel-pill.active {
  border-color: color-mix(in srgb, var(--pill-color) 70%, var(--border-strong));
  background: color-mix(in srgb, var(--pill-color) 11%, var(--surface));
  color: var(--text);
  font-weight: 600;
  box-shadow: var(--raise-shadow);
}

.panel-pill.active .pill-swatch {
  opacity: 1;
  height: 15px;
}

.panel-pill.saved-empty:not(.active) {
  border-style: dashed;
  background: transparent;
  box-shadow: none;
  opacity: 0.78;
}

.panel-pill.drag-over {
  border-color: var(--pill-color);
  border-style: solid;
  outline: 2px solid var(--pill-color);
  outline-offset: 1px;
  background: color-mix(in srgb, var(--pill-color) 18%, var(--surface));
  color: var(--text);
  transform: scale(1.03);
}

.pill-label {
  max-width: 102px;
  line-height: 1.25;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pill-count {
  font-size: 10.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  padding: 0 5px;
  height: 16px;
  line-height: 16px;
  border-radius: var(--r-pill);
  background: var(--bg-subtle);
  color: var(--text-muted);
  box-shadow: inset 0 1px 1px rgba(0, 0, 0, 0.08);
}

.panel-pill.active .pill-count {
  background: color-mix(in srgb, var(--pill-color) 16%, var(--bg-subtle));
  color: var(--text);
}

.add-group-slot {
  width: clamp(22px, calc(100% - 2px), 38px);
  height: clamp(22px, calc(100% - 2px), 38px);
  padding: 0;
  border: 1px dashed var(--border-strong);
  border-radius: var(--r-sm);
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  transition:
    background-color var(--dur-instant) var(--ease-snap),
    border-color var(--dur-instant) var(--ease-snap),
    color var(--dur-instant) var(--ease-snap),
    box-shadow var(--dur-instant) var(--ease-snap),
    transform var(--dur-instant) var(--ease-snap);
}

.add-group-slot svg {
  width: 13px;
  height: 13px;
}

.add-group-slot:hover {
  border-style: solid;
  border-color: var(--accent);
  background: var(--surface);
  color: var(--accent);
  box-shadow: var(--raise-shadow);
}

.add-group-slot:active {
  transform: translateY(1px) scale(0.95);
  box-shadow: var(--press-shadow);
}

/* Recessed Search Well */
.search-bar {
  grid-area: search;
  display: flex;
  align-items: center;
  padding: 5px 8px;
  border-bottom: 1px solid var(--border);
  background: var(--bg);
}

.search-field {
  position: relative;
  display: flex;
  align-items: center;
  width: 100%;
  height: 100%;
}

.search-glyph {
  position: absolute;
  left: 10px;
  width: 14px;
  height: 14px;
  color: var(--text-muted);
  pointer-events: none;
  transition: color var(--dur-instant) var(--ease-snap);
}

.search-field:focus-within .search-glyph {
  color: var(--accent);
}

.search-input {
  width: 100%;
  height: 100%;
  min-height: 24px;
  padding: 0 32px 0 31px;
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  background: var(--bg-subtle);
  box-shadow: var(--well-shadow);
  outline: none;
  font-size: 12.5px;
  transition:
    border-color var(--dur-fast) var(--ease-snap),
    background-color var(--dur-fast) var(--ease-snap),
    box-shadow var(--dur-fast) var(--ease-snap);
}

.search-input.has-count {
  padding-right: 60px;
}

.search-input::placeholder {
  color: var(--text-muted);
}

.search-input:focus {
  border-color: var(--accent);
  box-shadow: var(--well-focus);
  background: var(--surface);
}

.match-pill {
  position: absolute;
  right: 31px;
  padding: 1px 6px;
  border-radius: var(--r-pill);
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 10.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
  animation: vb-pop-in var(--dur-instant) var(--ease-snap);
}

.search-clear {
  position: absolute;
  right: 5px;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 1px solid var(--border);
  border-radius: 5px;
  background: var(--surface);
  color: var(--text-muted);
  box-shadow: var(--raise-shadow);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition:
    border-color var(--dur-instant) var(--ease-snap),
    color var(--dur-instant) var(--ease-snap),
    transform var(--dur-instant) var(--ease-snap);
}

.search-clear svg {
  width: 11.5px;
  height: 11.5px;
}

.search-clear:hover {
  border-color: var(--border-strong);
  color: var(--text);
}

.search-clear:active {
  transform: translateY(1px) scale(0.94);
  box-shadow: var(--press-shadow);
}

.search-esc-hint {
  position: absolute;
  right: 8px;
  padding: 1.5px 6px;
  border: 1px solid var(--border-strong);
  border-radius: 5px;
  background: var(--bg-subtle);
  box-shadow: var(--kbd-shadow);
  font-size: 10px;
  font-weight: 600;
  color: var(--text-muted);
  pointer-events: none;
  user-select: none;
}

/* Tactile Quick-Start Onboarding Checklist */
.onboarding-card {
  grid-area: onboarding;
  margin: 6px 8px 2px;
  padding: 7px 9px;
  border-radius: var(--r-md);
  border: 1px solid var(--border-strong);
  background: var(--surface);
  box-shadow: var(--raise-shadow);
  display: flex;
  flex-direction: column;
  gap: 5px;
  animation: vb-slide-down var(--dur-fast) var(--ease-out);
}

.ob-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.ob-toggle {
  flex: 1;
  min-width: 0;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0;
  border: none;
  background: transparent;
  cursor: pointer;
  color: var(--text);
  text-align: left;
}

.ob-icon {
  width: 18px;
  height: 18px;
  border-radius: 6px;
  background: var(--accent-soft);
  color: var(--accent);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  transition: background-color var(--dur-fast) var(--ease-snap), color var(--dur-fast) var(--ease-snap);
}

.ob-icon.done {
  background: var(--success-soft);
  color: var(--success);
  animation: vb-check-pop var(--dur-mid) var(--ease-snap);
}

.ob-icon svg {
  width: 12px;
  height: 12px;
}

.ob-title {
  font-size: 12px;
  font-weight: 650;
  letter-spacing: -0.01em;
}

.ob-count {
  font-size: 10.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  padding: 1px 6px;
  border-radius: var(--r-pill);
  background: var(--bg-subtle);
  color: var(--text-muted);
  box-shadow: inset 0 1px 1px rgba(0, 0, 0, 0.08);
}

.ob-chevron {
  width: 12px;
  height: 12px;
  color: var(--text-muted);
  transition: transform var(--dur-fast) var(--ease-snap);
}

.ob-chevron.collapsed {
  transform: rotate(-90deg);
}

.ob-dismiss {
  padding: 2px 7px;
  border: 1px solid transparent;
  border-radius: var(--r-xs);
  background: transparent;
  color: var(--text-muted);
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  transition:
    background-color var(--dur-instant) var(--ease-snap),
    color var(--dur-instant) var(--ease-snap),
    border-color var(--dur-instant) var(--ease-snap);
}

.ob-dismiss:hover {
  background: var(--bg-hover);
  border-color: var(--border);
  color: var(--text);
}

.ob-dismiss.complete {
  background: var(--success-soft);
  border-color: color-mix(in srgb, var(--success) 40%, transparent);
  color: var(--success);
  font-weight: 600;
}

.ob-progress {
  height: 4px;
  border-radius: var(--r-pill);
  background: var(--bg-subtle);
  box-shadow: var(--well-shadow);
  overflow: hidden;
}

.ob-progress-fill {
  display: block;
  height: 100%;
  border-radius: var(--r-pill);
  background: var(--accent);
  transition: width 240ms var(--ease-out), background-color 200ms ease;
}

.ob-progress-fill.done {
  background: var(--success);
}

.ob-steps {
  display: flex;
  flex-direction: column;
  gap: 2px;
  animation: vb-slide-down var(--dur-fast) var(--ease-out);
}

.ob-step {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  padding: 3.5px 6px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--text);
  font-size: 11.5px;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
  transition:
    background-color var(--dur-instant) var(--ease-snap),
    border-color var(--dur-instant) var(--ease-snap),
    transform var(--dur-instant) var(--ease-snap);
}

.ob-step:hover {
  background: var(--bg-hover);
  border-color: var(--border);
}

.ob-step:active {
  transform: translateY(0.5px);
}

.ob-step.done {
  color: var(--text-muted);
}

.ob-step.done .ob-step-text {
  text-decoration: line-through;
  text-decoration-color: color-mix(in srgb, var(--text-muted) 60%, transparent);
}

.ob-check {
  width: 15px;
  height: 15px;
  border-radius: 5px;
  border: 1.5px solid var(--border-strong);
  background: var(--bg-subtle);
  box-shadow: var(--well-shadow);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  color: var(--success-text);
  transition:
    background-color var(--dur-fast) var(--ease-snap),
    border-color var(--dur-fast) var(--ease-snap);
}

.ob-step.done .ob-check {
  background: var(--success);
  border-color: var(--success);
  box-shadow: none;
  animation: vb-check-pop var(--dur-mid) var(--ease-snap);
}

.ob-check svg {
  width: 10px;
  height: 10px;
}

/* Multi-selection Kinetic Action Bar */
.selection-bar {
  grid-area: selection;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 9px;
  border-bottom: 1px solid color-mix(in srgb, var(--accent) 30%, var(--border));
  background: var(--bg-selected);
  font-size: 11.5px;
  animation: vb-slide-down var(--dur-instant) var(--ease-snap);
}

.sel-count {
  font-weight: 650;
  color: var(--accent);
  white-space: nowrap;
}

.sel-actions {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
}

.sel-action,
.sel-clear {
  padding: 2.5px 9px;
  border-radius: 6px;
  border: 1px solid var(--border-strong);
  background: var(--surface);
  box-shadow: var(--raise-shadow);
  color: var(--text);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  transition:
    background-color var(--dur-instant) var(--ease-snap),
    border-color var(--dur-instant) var(--ease-snap),
    transform var(--dur-instant) var(--ease-snap);
}

.sel-action {
  background: var(--accent);
  border-color: transparent;
  color: var(--accent-text);
  box-shadow: var(--accent-key-shadow);
}

.sel-action:hover {
  background: var(--accent-hover);
}

.sel-clear:hover {
  background: var(--bg-hover);
}

.sel-action:active,
.sel-clear:active {
  transform: translateY(1px);
  box-shadow: var(--press-shadow);
}

/* Pinned Tabs Tray */
.pinned-strip {
  grid-area: pinned;
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  padding: 6px 8px;
  border-bottom: 1px solid var(--border);
  background: color-mix(in srgb, var(--bg-subtle) 55%, var(--bg));
}

.pinned-tile {
  position: relative;
  width: calc(var(--icon-size) + 16px);
  height: calc(var(--icon-size) + 14px);
  border: 1px solid var(--border);
  border-radius: var(--r-sm);
  background: var(--surface);
  box-shadow: var(--raise-shadow);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  transition:
    background-color var(--dur-instant) var(--ease-snap),
    border-color var(--dur-instant) var(--ease-snap),
    box-shadow var(--dur-instant) var(--ease-snap),
    transform var(--dur-instant) var(--ease-snap);
}

.pinned-tile:hover {
  border-color: var(--border-strong);
  box-shadow: var(--raise-shadow-hover);
  transform: translateY(-1px);
}

.pinned-tile:active {
  transform: translateY(1px) scale(0.94);
  box-shadow: var(--press-shadow);
}

.pinned-tile.active {
  background: var(--bg-active);
  border-color: var(--accent);
  box-shadow: var(--raise-shadow);
}

.pinned-tile.discarded {
  border-style: dashed;
  background: transparent;
  box-shadow: none;
  opacity: 0.62;
}

.pinned-tile img,
.pinned-fallback {
  width: var(--icon-size);
  height: var(--icon-size);
  border-radius: 3px;
  color: var(--text-muted);
}

.pinned-audio {
  position: absolute;
  top: 2px;
  right: 2px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 0 1.5px var(--surface);
}

/* Main Body */
.view-body {
  grid-area: body;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

/* Tactile Adaptive Instrument Dock */
.tool-dock {
  grid-area: dock;
  display: flex;
  align-items: stretch;
  justify-content: space-between;
  gap: 4px;
  padding: 3px 6px;
  border-top: 1px solid var(--border);
  background: var(--bg-subtle);
  box-shadow: inset 0 1px 0 var(--bevel-top);
}

.dock-lenses,
.dock-utilities {
  display: flex;
  align-items: stretch;
  gap: 3px;
}

.dock-lenses {
  flex: 1;
  min-width: 0;
}

.dock-utilities {
  padding-left: 4px;
  border-left: 1px solid var(--border);
}

.dock-btn {
  position: relative;
  flex: 1;
  min-width: 0;
  height: 100%;
  min-height: 0;
  padding: 2px 4px;
  border: 1px solid transparent;
  border-radius: var(--r-sm);
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  transition:
    background-color var(--dur-instant) var(--ease-snap),
    border-color var(--dur-instant) var(--ease-snap),
    color var(--dur-instant) var(--ease-snap),
    box-shadow var(--dur-instant) var(--ease-snap),
    transform var(--dur-instant) var(--ease-snap);
}

.dock-btn svg {
  width: var(--ui-icon-size);
  height: var(--ui-icon-size);
  flex-shrink: 0;
}

.dock-label {
  display: none;
  font-size: 10px;
  font-weight: 550;
  line-height: 1.2;
  white-space: nowrap;
  flex-shrink: 0;
}

.dock-btn:hover {
  background: color-mix(in srgb, var(--surface) 78%, transparent);
  border-color: var(--border);
  color: var(--text);
  box-shadow: var(--raise-shadow);
}

.dock-btn:active {
  transform: translateY(1px) scale(0.95);
  box-shadow: var(--press-shadow);
}

.dock-btn.active {
  background: color-mix(in srgb, var(--bg-active) 55%, var(--surface));
  border-color: color-mix(in srgb, var(--accent) 48%, var(--border-strong));
  color: var(--accent);
  font-weight: 600;
  box-shadow: var(--raise-shadow);
}

.dock-util {
  flex: 0 0 auto;
  padding: 2px 6px;
}

.panel-pill:focus-visible,
.add-group-slot:focus-visible,
.dock-btn:focus-visible,
.pinned-tile:focus-visible,
.sel-action:focus-visible,
.sel-clear:focus-visible,
.ob-toggle:focus-visible,
.ob-dismiss:focus-visible,
.ob-step:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}

/* ============================================================================
   CONFIGURABLE LAYOUT MODES
   Orthogonal 6-column x 10-row grid:
   Cols: 1=left-dock | 2=left-groups | 3=center-main | 4=center-combined-dock | 5=right-groups | 6=right-dock
   Rows: 1=top-dock/combined | 2=top-groups | 3=top-search | 4=pinned | 5=selection | 6=onboarding | 7=body | 8=bottom-search | 9=bottom-groups | 10=bottom-dock/combined
   ============================================================================ */

/* Center content stack — pinned tabs anchor above transient onboarding/selection banners */
.shell:not(.is-popup) .pinned-strip {
  grid-column: 3 / 5;
  grid-row: 4;
}

.shell:not(.is-popup) .selection-bar {
  grid-column: 3 / 5;
  grid-row: 5;
}

.shell:not(.is-popup) .onboarding-card {
  grid-column: 3 / 5;
  grid-row: 6;
}

.shell:not(.is-popup) .view-body {
  grid-column: 3 / 5;
  grid-row: 7;
}

/* Search bar position & adjustable height */
.shell:not(.is-popup) .search-bar {
  grid-column: 3 / 5;
  height: var(--search-bar-size);
}

.shell:not(.is-popup)[data-search-pos='top'] .search-bar {
  grid-row: 3;
  border-bottom: 1px solid var(--border);
  border-top: none;
}

.shell:not(.is-popup)[data-search-pos='bottom'] .search-bar {
  grid-row: 8;
  border-bottom: none;
  border-top: 1px solid var(--border);
}

/* Panel buttons bar (separate) */
.shell:not(.is-popup)[data-dock-combined='false'][data-dock-pos='top'] .tool-dock {
  grid-column: 3 / 5;
  grid-row: 1;
  min-height: var(--panel-bar-size);
  border-top: none;
  border-bottom: 1px solid var(--border);
  box-shadow: inset 0 -1px 0 var(--bevel-bottom);
}

.shell:not(.is-popup)[data-dock-combined='false'][data-dock-pos='bottom'] .tool-dock {
  grid-column: 3 / 5;
  grid-row: 10;
  min-height: var(--panel-bar-size);
  border-top: 1px solid var(--border);
  border-bottom: none;
  box-shadow: inset 0 1px 0 var(--bevel-top);
}

.shell:not(.is-popup)[data-dock-combined='false'][data-dock-pos='left'] .tool-dock {
  grid-column: 1 / 2;
  grid-row: 1 / 11;
  width: max(var(--panel-bar-size), calc(var(--ui-icon-size) + 16px));
  border-right: 1px solid var(--border);
}

.shell:not(.is-popup)[data-dock-combined='false'][data-dock-pos='right'] .tool-dock {
  grid-column: 6 / 7;
  grid-row: 1 / 11;
  width: max(var(--panel-bar-size), calc(var(--ui-icon-size) + 16px));
  border-left: 1px solid var(--border);
}

/* Tab groups bar (separate) */
.shell:not(.is-popup)[data-dock-combined='false'][data-groups-pos='top'] .panel-bar {
  grid-column: 3 / 5;
  grid-row: 2;
  height: clamp(30px, var(--groups-bar-size), 72px);
  border-bottom: 1px solid var(--border);
  border-top: none;
  box-shadow: inset 0 -1px 0 var(--bevel-bottom);
}

.shell:not(.is-popup)[data-dock-combined='false'][data-groups-pos='bottom'] .panel-bar {
  grid-column: 3 / 5;
  grid-row: 9;
  height: clamp(30px, var(--groups-bar-size), 72px);
  border-bottom: none;
  border-top: 1px solid var(--border);
  box-shadow: inset 0 1px 0 var(--bevel-top);
}

.shell:not(.is-popup)[data-dock-combined='false'][data-groups-pos='left'] .panel-bar {
  grid-column: 2 / 3;
  grid-row: 1 / 11;
  width: var(--groups-bar-size);
  border-bottom: none;
  border-right: 1px solid var(--border);
  box-shadow: none;
}

.shell:not(.is-popup)[data-dock-combined='false'][data-groups-pos='right'] .panel-bar {
  grid-column: 5 / 6;
  grid-row: 1 / 11;
  width: var(--groups-bar-size);
  border-bottom: none;
  border-left: 1px solid var(--border);
  box-shadow: none;
}

/* Combined panel buttons + tab groups bar (Top or Bottom) */
.shell:not(.is-popup)[data-dock-combined='true'][data-dock-pos='top'] .panel-bar {
  grid-column: 3 / 4;
  grid-row: 1;
  min-height: var(--panel-bar-size);
  border-bottom: 1px solid var(--border);
  border-top: none;
  box-shadow: inset 0 -1px 0 var(--bevel-bottom);
}

.shell:not(.is-popup)[data-dock-combined='true'][data-dock-pos='top'] .tool-dock {
  grid-column: 4 / 5;
  grid-row: 1;
  min-height: var(--panel-bar-size);
  border-top: none;
  border-bottom: 1px solid var(--border);
  border-left: 1px solid var(--border);
  box-shadow: inset 0 -1px 0 var(--bevel-bottom);
  padding: 4px 6px;
  gap: 4px;
  align-items: center;
}

.shell:not(.is-popup)[data-dock-combined='true'][data-dock-pos='bottom'] .panel-bar {
  grid-column: 3 / 4;
  grid-row: 10;
  min-height: var(--panel-bar-size);
  border-bottom: none;
  border-top: 1px solid var(--border);
  box-shadow: inset 0 1px 0 var(--bevel-top);
}

.shell:not(.is-popup)[data-dock-combined='true'][data-dock-pos='bottom'] .tool-dock {
  grid-column: 4 / 5;
  grid-row: 10;
  min-height: var(--panel-bar-size);
  border-top: 1px solid var(--border);
  border-bottom: none;
  border-left: 1px solid var(--border);
  box-shadow: inset 0 1px 0 var(--bevel-top);
  padding: 4px 6px;
  gap: 4px;
  align-items: center;
}

.shell:not(.is-popup)[data-dock-combined='true'] .dock-btn {
  flex: 0 0 auto;
  width: max(calc(var(--ui-icon-size) + 10px), calc(var(--panel-bar-size) - 10px));
  height: max(calc(var(--ui-icon-size) + 10px), calc(var(--panel-bar-size) - 10px));
  padding: 0;
}

/* Shared vertical rail styling for Left / Right dock */
.shell:not(.is-popup)[data-dock-combined='false'][data-dock-pos='left'] .tool-dock,
.shell:not(.is-popup)[data-dock-combined='false'][data-dock-pos='right'] .tool-dock {
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  padding: 7px 4px;
  gap: 6px;
  border-top: none;
  box-shadow: none;
}

.shell:not(.is-popup)[data-dock-combined='false'][data-dock-pos='left'] .dock-lenses,
.shell:not(.is-popup)[data-dock-combined='false'][data-dock-pos='right'] .dock-lenses {
  flex-direction: column;
  align-items: center;
  flex: 0 0 auto;
  gap: 4px;
  width: 100%;
}

.shell:not(.is-popup)[data-dock-combined='false'][data-dock-pos='left'] .dock-utilities,
.shell:not(.is-popup)[data-dock-combined='false'][data-dock-pos='right'] .dock-utilities {
  flex-direction: column;
  align-items: center;
  margin-top: auto;
  padding-left: 0;
  padding-top: 6px;
  border-left: none;
  border-top: 1px solid var(--border);
  width: 100%;
}

.shell:not(.is-popup)[data-dock-combined='false'][data-dock-pos='left'] .dock-btn,
.shell:not(.is-popup)[data-dock-combined='false'][data-dock-pos='right'] .dock-btn {
  flex: 0 0 auto;
  width: 100%;
  min-width: 0;
  height: max(calc(var(--ui-icon-size) + 10px), calc(var(--panel-bar-size) - 8px));
  padding: 0;
}

/* Shared vertical rail styling for Left / Right tab groups bar */
.shell:not(.is-popup)[data-dock-combined='false'][data-groups-pos='left'] .panel-bar,
.shell:not(.is-popup)[data-dock-combined='false'][data-groups-pos='right'] .panel-bar {
  container-type: inline-size;
  container-name: group-rail;
  flex-direction: column;
  align-items: stretch;
  padding: 6px 4px;
}

.shell:not(.is-popup)[data-dock-combined='false'][data-groups-pos='left'] .panel-strip,
.shell:not(.is-popup)[data-dock-combined='false'][data-groups-pos='right'] .panel-strip {
  flex-direction: column;
  align-items: stretch;
  overflow-y: auto;
  overflow-x: hidden;
  gap: 4px;
  width: 100%;
  padding: 0;
}

.shell:not(.is-popup)[data-dock-combined='false'][data-groups-pos='left'] .panel-pill,
.shell:not(.is-popup)[data-dock-combined='false'][data-groups-pos='right'] .panel-pill {
  width: 100%;
  height: 30px;
  min-width: 0;
  padding: 0 6px;
  justify-content: flex-start;
}

.shell:not(.is-popup)[data-dock-combined='false'][data-groups-pos='left'] .pill-label,
.shell:not(.is-popup)[data-dock-combined='false'][data-groups-pos='right'] .pill-label {
  flex: 1;
  min-width: 0;
  max-width: none;
  text-align: left;
}

.shell:not(.is-popup)[data-dock-combined='false'][data-groups-pos='left'] .add-group-slot,
.shell:not(.is-popup)[data-dock-combined='false'][data-groups-pos='right'] .add-group-slot {
  width: 100%;
  height: 28px;
}

@container group-rail (max-width: 64px) {
  .panel-pill {
    justify-content: center !important;
    padding: 0 3px !important;
    gap: 3px;
  }

  .pill-label {
    display: none;
  }

  .pill-count {
    padding: 0 4px;
    font-size: 9.5px;
  }
}

@container group-rail (max-width: 44px) {
  .pill-count {
    display: none;
  }

  .pill-swatch {
    width: 10px;
    height: 10px;
    border-radius: 3px;
  }
}

/* ============================================================================
   CONTAINER QUERIES — Responsive Sizing & Labels
   ============================================================================ */

/* Ultra-narrow sidebar (< 240px): compact pills & tighter chrome */
@container vberry-shell (max-width: 239px) {
  .panel-bar {
    padding: 4px 6px;
  }

  .panel-pill {
    padding: 0 7px 0 6px;
    font-size: 11.5px;
  }

  .pill-label {
    max-width: 68px;
  }

  .search-bar {
    padding: 4px 6px;
  }

  .search-input {
    font-size: 12px;
  }

  .pinned-strip {
    padding: 5px 6px;
    gap: 4px;
  }
}

/* Standard & wider horizontal uncombined docks (>= 310px) when tall enough: crisp non-clipping micro-labels */
@container vberry-shell (min-width: 310px) {
  .shell:not(.is-popup)[data-dock-combined='false'][data-dock-compact='false'][data-dock-pos='bottom']
    .dock-label,
  .shell:not(.is-popup)[data-dock-combined='false'][data-dock-compact='false'][data-dock-pos='top']
    .dock-label {
    display: block;
  }
}

/* Wider sidebar (>= 380px): more breathing room for group labels */
@container vberry-shell (min-width: 380px) {
  .shell:not(.is-popup) .pill-label {
    max-width: 132px;
  }
}

/* ============================================================================
   POPUP MODE — Tactile Spotlight Command Palette
   ============================================================================ */
.shell.is-popup {
  grid-template-columns: minmax(0, 1fr) auto;
  grid-template-rows: auto auto auto auto minmax(0, 1fr) auto;
  grid-template-areas:
    'search search'
    'groups dock'
    'selection selection'
    'pinned pinned'
    'body body'
    'footer footer';
}

.shell.is-popup .panel-pill {
  height: 28px;
}

.shell.is-popup .add-group-slot {
  width: 28px;
  height: 28px;
}

.shell.is-popup .search-bar {
  padding: 10px 12px;
  background: var(--bg-subtle);
  border-bottom: 1px solid var(--border);
}

.shell.is-popup .search-glyph {
  left: 12px;
  width: 15px;
  height: 15px;
}

.shell.is-popup .search-input {
  height: 38px;
  padding: 0 46px 0 36px;
  font-size: 13.5px;
  border-radius: 9px;
  background: var(--surface);
}

.shell.is-popup .search-input.has-count {
  padding-right: 72px;
}

.shell.is-popup .search-clear {
  right: 7px;
  width: 24px;
  height: 24px;
}

.shell.is-popup .match-pill {
  right: 36px;
}

.shell.is-popup .panel-bar {
  padding: 6px 8px 6px 12px;
  background: var(--bg);
  box-shadow: none;
}

.shell.is-popup .tool-dock {
  border-top: none;
  border-bottom: 1px solid var(--border);
  border-left: 1px solid var(--border);
  background: var(--bg);
  box-shadow: none;
  padding: 6px 10px 6px 8px;
  align-items: center;
}

.shell.is-popup .dock-btn {
  flex: 0 0 auto;
  width: calc(var(--ui-icon-size) + 12px);
  height: calc(var(--ui-icon-size) + 12px);
  padding: 0;
}

.shell.is-popup .pinned-strip {
  padding: 7px 12px;
}

/* Sculpted Mechanical Keycap Legend (Popup Footer) */
.popup-tip {
  grid-area: footer;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 12px;
  padding: 7px 10px 8px;
  border-top: 1px solid var(--border);
  background: var(--bg-subtle);
  color: var(--text-muted);
  font-size: 11px;
  user-select: none;
}

.popup-tip > span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.popup-tip kbd {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 19px;
  height: 19px;
  padding: 0 5px;
  border: 1px solid var(--border-strong);
  border-radius: 5px;
  background: var(--surface);
  box-shadow: var(--kbd-shadow);
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 600;
  color: var(--text);
}
</style>
