<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { recordRecentBookmark } from '@/shared/storage'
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

async function focusSearchBox() {
  await nextTick()
  searchInputRef.value?.focus({ preventScroll: true })
}

function clearSearchBox() {
  searchQuery.value = ''
  searchCursor.value = -1
  void focusSearchBox()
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
    // Render search results flat in likelihood order (index 0 = most likely match)
    return buildTabTree(ranked, {}, activeTabId.value)
  }

  return buildTabTree(panelList, treeMeta.value, activeTabId.value)
})

const visibleTabNodes = computed(() => activeTabList.value.filter(n => !n.hidden))

const isTabView = computed(() => {
  const kind = activeView.value.kind
  return kind === 'ungrouped' || kind === 'group' || kind === 'saved'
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
    return parts.length ? `Search ${parts.join(', ')}…` : 'Search…'
  }
  if (kind === 'bookmarks') return 'Search bookmarks…'
  if (kind === 'history') return 'Search history…'
  return 'Search tabs…'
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
})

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
    if (activated.kind === 'tab') {
      win.markTabActive(activated.tabId)
      await chrome.tabs.update(activated.tabId, { active: true }).catch(() => {})
      if (isPopup) window.close()
    }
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
      win.markTabActive(node.id)
      await chrome.tabs.update(node.id, { active: true }).catch(() => {})
      if (isPopup) window.close()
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

function onKeyDown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    const hadOverlay = Boolean(
      tabMenu.value || groupMenu.value || itemMenu.value || groupModal.value || bookmarkModal.value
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

  if (!isPopup || groupModal.value || bookmarkModal.value) return

  // Native Tab / Shift+Tab moves between UI controls and Enter/Space activates focused buttons.
  // ArrowUp/ArrowDown always navigate search results; printable non-space keys focus search.
  const el = searchInputRef.value
  if (!el || document.activeElement === el) return

  const activeTag = document.activeElement?.tagName
  const isTextControl =
    activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT'
  const isButtonControl = activeTag === 'BUTTON' || activeTag === 'A'

  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (!isTextControl) {
      el.focus({ preventScroll: true })
      onSearchKeyDown(e)
    }
    return
  }

  if (e.key === 'Enter' && !isTextControl && !isButtonControl) {
    if (searchCursor.value >= 0 || searchQuery.value.trim()) {
      el.focus({ preventScroll: true })
      onSearchKeyDown(e)
    }
    return
  }

  if (e.key === 'Backspace' && !isTextControl) {
    closeSelectedTabsByKey(e)
    return
  }

  if (
    !isTextControl &&
    e.key.length === 1 &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey &&
    !(isButtonControl && e.key === ' ')
  ) {
    el.focus({ preventScroll: true })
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
  <div class="shell">
    <!-- Top Tab Group & Utility Panel Bar -->
    <header class="panel-bar">
      <div class="panel-strip">
        <button
          type="button"
          class="panel-pill"
          :class="{
            active: activeView.kind === 'ungrouped',
            'drag-over': dragOverPanelKey === 'ungrouped',
          }"
          style="--pill-color: var(--accent)"
          title="Ungrouped Tabs (Right-click for panel actions)"
          @click="selectView({ kind: 'ungrouped' })"
          @contextmenu.prevent="openGroupContextMenu({ kind: 'ungrouped' }, $event)"
          @dragover.prevent="dragOverPanelKey = 'ungrouped'"
          @dragleave="dragOverPanelKey = null"
          @drop="handleDropOnPanel($event, UNGROUPED_ID)"
        >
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
          :style="{ '--pill-color': `var(--grp-${g.color})` }"
          :title="`${g.title || 'Group'} (Right-click for group actions)`"
          @click="selectView({ kind: 'group', groupId: g.id })"
          @contextmenu.prevent="openGroupContextMenu({ kind: 'native', group: g }, $event)"
          @dragover.prevent="dragOverPanelKey = `g_${g.id}`"
          @dragleave="dragOverPanelKey = null"
          @drop="handleDropOnPanel($event, g.id)"
        >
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
          :style="{ '--pill-color': `var(--grp-${sp.color})` }"
          :title="`${sp.title} (Right-click for group actions)`"
          @click="selectView({ kind: 'saved', savedId: sp.id })"
          @contextmenu.prevent="openGroupContextMenu({ kind: 'saved', panel: sp }, $event)"
          @dragover.prevent="dragOverPanelKey = `s_${sp.id}`"
          @dragleave="dragOverPanelKey = null"
          @drop="handleDropOnPanel($event, sp)"
        >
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
          class="icon-btn"
          title="New Tab Group"
          @click="openCreateGroupModal"
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path
              d="M8 2.75v10.5M2.75 8h10.5"
              fill="none"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linecap="round"
            />
          </svg>
        </button>
      </div>

      <div class="utility-strip">
        <button
          v-if="settings.unifiedSearch && (isPopup || !settings.hideUnifiedSearchInSidePanel)"
          type="button"
          class="icon-btn"
          :class="{ active: activeView.kind === 'search' }"
          title="Unified Search"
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
        </button>
        <button
          v-if="settings.showBookmarksPanel"
          type="button"
          class="icon-btn"
          :class="{ active: activeView.kind === 'bookmarks' }"
          title="Bookmarks"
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
        </button>
        <button
          v-if="settings.showHistoryPanel"
          type="button"
          class="icon-btn"
          :class="{ active: activeView.kind === 'history' }"
          title="History & Recently Closed"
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
        </button>
        <button
          v-if="settings.showSnapshotsPanel"
          type="button"
          class="icon-btn"
          :class="{ active: activeView.kind === 'snapshots' }"
          title="Snapshots"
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
        </button>
        <button
          type="button"
          class="icon-btn"
          title="VBerry Settings & Sidebery Import"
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
        </button>
      </div>
    </header>

    <!-- Search Bar -->
    <form v-if="activeView.kind !== 'snapshots'" role="search" class="search-bar" @submit.prevent>
      <div class="search-field">
        <svg class="search-glyph" viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" stroke-width="1.5" />
          <path
            d="m10.5 10.5 3.2 3.2"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
          />
        </svg>
        <input
          id="vberry-search"
          ref="searchInputRef"
          v-model="searchQuery"
          v-autofocus="isPopup"
          class="search-input"
          type="search"
          name="searchText"
          autocomplete="off"
          :placeholder="searchPlaceholder"
          @keydown="onSearchKeyDown"
        />
        <button
          v-if="searchQuery"
          type="button"
          tabindex="-1"
          class="search-clear"
          title="Clear search"
          @mousedown.prevent
          @click="clearSearchBox"
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path
              d="M4.5 4.5l7 7m0-7-7 7"
              fill="none"
              stroke="currentColor"
              stroke-width="1.65"
              stroke-linecap="round"
            />
          </svg>
        </button>
      </div>
    </form>

    <!-- Pinned Tabs Strip -->
    <div v-if="pinnedTabs.length && isTabView" class="pinned-strip">
      <button
        v-for="pt in pinnedTabs"
        :key="pt.id"
        type="button"
        class="pinned-tile"
        :class="{ active: pt.id === activeTabId, discarded: pt.discarded, audible: pt.audible }"
        :title="pt.title || pt.url"
        @mousedown.left="pt.id !== undefined && activateTab(pt.id, $event)"
        @keydown.enter.prevent="pt.id !== undefined && activateTab(pt.id)"
        @keydown.space.prevent="pt.id !== undefined && activateTab(pt.id)"
        @auxclick.middle.prevent="pt.id !== undefined && closeTab(pt.id)"
        @contextmenu.prevent="openTabContextMenu(pt, $event)"
      >
        <img v-if="getTabFaviconUrl(pt)" :src="getTabFaviconUrl(pt)" alt="" />
        <svg v-else class="pinned-fallback" viewBox="0 0 16 16" aria-hidden="true">
          <rect
            x="2.5"
            y="2.5"
            width="11"
            height="11"
            rx="2.5"
            fill="none"
            stroke="currentColor"
            stroke-width="1.4"
          />
          <path d="M2.5 6h11" fill="none" stroke="currentColor" stroke-width="1.3" />
        </svg>
        <span v-if="pt.audible && !pt.mutedInfo?.muted" class="pinned-audio" />
      </button>
    </div>

    <!-- Main View -->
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
            openItemContextMenu({ kind: 'bookmark', node, fromSearch: Boolean(searchQuery.trim()) }, e)
        "
        @panel-context-menu="e => openItemContextMenu({ kind: 'bookmark-panel' }, e)"
        @add-bookmark="parentId => openAddBookmarkModal(parentId)"
        @add-folder="parentId => openAddFolderModal(parentId)"
        @bookmark-active-tab="parentId => bookmarkActiveTabInFolder(parentId)"
        @edit-bookmark="node => openEditBookmarkModal(node)"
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
      <span><kbd>Tab</kbd> navigate controls</span>
      <span><kbd>↑↓</kbd> {{ isTabView ? 'select tab' : 'select result' }}</span>
      <span><kbd>Enter</kbd> open</span>
      <span v-if="isTabView"><kbd>Backspace</kbd> close tab</span>
      <span><kbd>Esc</kbd> close</span>
    </footer>
  </div>
</template>

<style scoped>
.shell {
  display: flex;
  flex-direction: column;
  height: 100vh;
  overflow: hidden;
  background: var(--bg);
}

.panel-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 5px;
  padding: 6px 8px;
  border-bottom: 1px solid var(--border);
  background: var(--bg-subtle);
}

.panel-strip {
  display: flex;
  align-items: center;
  gap: 4px;
  overflow-x: auto;
  flex: 1;
  scrollbar-width: none;
}

.panel-strip::-webkit-scrollbar {
  display: none;
}

.utility-strip {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
  padding-left: 5px;
  border-left: 1px solid var(--border);
}

.panel-pill {
  --pill-color: var(--accent);
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 27px;
  padding: 0 9px;
  border: 1px solid color-mix(in srgb, var(--pill-color) 62%, var(--border));
  border-radius: 7px;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
  font-size: 12px;
  font-weight: 500;
  transition: background-color 0.1s ease, border-color 0.1s ease, color 0.1s ease, box-shadow 0.1s ease;
}

.panel-pill:hover {
  border-color: var(--pill-color);
  background: color-mix(in srgb, var(--pill-color) 10%, var(--bg-hover));
  color: var(--text);
}

.panel-pill.active {
  border-color: var(--pill-color);
  background: color-mix(in srgb, var(--pill-color) 15%, var(--surface));
  color: var(--text);
  box-shadow: inset 0 0 0 0.5px var(--pill-color), var(--shadow-sm);
}

.panel-pill.active .pill-count {
  color: var(--text);
  opacity: 0.82;
}

.panel-pill.saved-empty:not(.active) {
  opacity: 0.72;
}

.panel-pill.drag-over {
  border-color: var(--pill-color);
  outline: 2px solid var(--pill-color);
  background: color-mix(in srgb, var(--pill-color) 18%, var(--surface));
  color: var(--text);
}

.pill-label {
  max-width: 98px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pill-count {
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
  color: var(--text-muted);
}

.icon-btn {
  width: calc(var(--ui-icon-size) + 9px);
  height: calc(var(--ui-icon-size) + 9px);
  padding: 0;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  transition: background-color 0.1s ease, color 0.1s ease, border-color 0.1s ease;
}

.icon-btn svg {
  width: var(--ui-icon-size);
  height: var(--ui-icon-size);
}

.icon-btn:hover {
  background: var(--bg-hover);
  color: var(--text);
}

.icon-btn.active {
  background: var(--accent-soft);
  color: var(--accent);
}

.panel-pill:focus-visible,
.icon-btn:focus-visible,
.pinned-tile:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}

.search-bar {
  padding: 6px 8px;
  border-bottom: 1px solid var(--border);
  background: var(--bg);
}

.search-field {
  position: relative;
  display: flex;
  align-items: center;
}

.search-glyph {
  position: absolute;
  left: 9px;
  width: 13.5px;
  height: 13.5px;
  color: var(--text-muted);
  pointer-events: none;
}

.search-field:focus-within .search-glyph {
  color: var(--accent);
}

.search-input {
  width: 100%;
  height: 30px;
  padding: 0 28px 0 29px;
  border: 1px solid var(--border);
  border-radius: 7px;
  background: var(--bg-subtle);
  outline: none;
  font-size: 12.5px;
  transition: border-color 0.12s ease, background-color 0.12s ease, box-shadow 0.12s ease;
}

.search-input::placeholder {
  color: var(--text-muted);
}

.search-input:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-soft);
  background: var(--surface);
}

.search-clear {
  position: absolute;
  right: 5px;
  width: 20px;
  height: 20px;
  padding: 0;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.search-clear svg {
  width: 12px;
  height: 12px;
}

.search-clear:hover {
  background: var(--bg-hover);
  color: var(--text);
}

.pinned-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  padding: 6px 8px;
  border-bottom: 1px solid var(--border);
  background: var(--bg);
}

.view-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.pinned-tile {
  position: relative;
  width: calc(var(--icon-size) + 15px);
  height: calc(var(--icon-size) + 13px);
  border: 1px solid var(--border);
  border-radius: 7px;
  background: var(--surface);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  transition: background-color 0.1s ease, border-color 0.1s ease;
}

.pinned-tile:hover {
  background: var(--bg-hover);
  border-color: var(--border-strong);
}

.pinned-tile.active {
  background: var(--bg-active);
  border-color: var(--accent);
}

.pinned-tile.active::after {
  content: '';
  position: absolute;
  left: 6px;
  right: 6px;
  bottom: 2px;
  height: 2px;
  border-radius: 2px;
  background: var(--accent);
}

.pinned-tile.discarded {
  opacity: 0.56;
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
  top: 3px;
  right: 3px;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--accent);
}

.popup-tip {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 10px;
  padding: 6px 10px;
  border-top: 1px solid var(--border);
  background: var(--bg-subtle);
  color: var(--text-muted);
  font-size: 11px;
  flex-shrink: 0;
  user-select: none;
}

.popup-tip kbd {
  padding: 1px 5px;
  margin-right: 3px;
  border: 1px solid var(--border-strong);
  border-radius: 4px;
  background: var(--surface);
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--text);
}
</style>
