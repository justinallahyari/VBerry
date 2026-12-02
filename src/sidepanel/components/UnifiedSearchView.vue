<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import type { ChromeGroupColor, SavedPanel, Settings } from '@/shared/types'
import { getChromeFaviconUrl, loadRecentBookmarkUrls, STORAGE_KEYS } from '@/shared/storage'
import { formatClockTime, getTabFaviconUrl, shortHost } from '@/shared/format'
import { historyStartTime, rankSearchItems } from '@/shared/search'
import {
  flattenBookmarkLinks,
  searchNonTrashBookmarks,
  stripTrashFolders,
} from '@/shared/bookmarks'
import { UNGROUPED_ID } from '@/shared/groups'

const props = defineProps<{
  query: string
  activeIndex?: number
  activeTabId?: number | null
  tabs: chrome.tabs.Tab[]
  groups: chrome.tabGroups.TabGroup[]
  savedPanels: SavedPanel[]
  virtualGroupMap: Record<number, string>
  settings: Settings
}>()

const emit = defineEmits<{
  activateTab: [tabId: number, e: MouseEvent]
  openBookmarkUrl: [url: string, background: boolean]
  openHistoryUrl: [url: string, background: boolean]
  tabContextMenu: [tab: chrome.tabs.Tab, e: MouseEvent]
  bookmarkContextMenu: [node: chrome.bookmarks.BookmarkTreeNode, e: MouseEvent]
  historyContextMenu: [item: chrome.history.HistoryItem, e: MouseEvent]
}>()

const containerRef = ref<HTMLElement | null>(null)
const bookmarkResults = ref<chrome.bookmarks.BookmarkTreeNode[]>([])
const historyResults = ref<chrome.history.HistoryItem[]>([])
let loadSeq = 0

const groupById = computed(() => new Map(props.groups.map(g => [g.id, g])))
const savedById = computed(() => new Map(props.savedPanels.map(p => [p.id, p])))

const isSearching = computed(() => props.query.trim().length > 0)

const isTabActive = (tab: chrome.tabs.Tab): boolean =>
  props.activeTabId !== undefined ? tab.id === props.activeTabId : Boolean(tab.active)

const tabResults = computed<chrome.tabs.Tab[]>(() => {
  const q = props.query.trim()
  const pool = props.tabs.filter(t => t.id !== undefined)
  if (q) {
    if (!props.settings.unifiedSearchTabs) return []
    return rankSearchItems(pool, q, t => ({
      title: t.title,
      url: t.url || t.pendingUrl,
      tieBreaker: (isTabActive(t) ? 1e12 : 0) + (t.lastAccessed ?? 0),
    })).slice(0, 25)
  }
  if (!props.settings.unifiedEmptyShowTabs) return []
  return [...pool]
    .sort(
      (a, b) =>
        (isTabActive(b) ? 1 : 0) - (isTabActive(a) ? 1 : 0) ||
        (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0)
    )
    .slice(0, 15)
})

async function loadRecentBookmarks(): Promise<chrome.bookmarks.BookmarkTreeNode[]> {
  const [tree, mruUrls, hist] = await Promise.all([
    chrome.bookmarks.getTree().catch(() => []),
    loadRecentBookmarkUrls(),
    chrome.history.search({ text: '', maxResults: 200, startTime: 0 }).catch(() => []),
  ])
  const links = flattenBookmarkLinks(stripTrashFolders(tree))
  if (!links.length) return []

  const mruRank = new Map<string, number>()
  mruUrls.forEach((u, i) => {
    if (!mruRank.has(u)) mruRank.set(u, i)
  })
  const visitTime = new Map<string, number>()
  for (const h of hist) {
    if (h.url && h.lastVisitTime) {
      const cur = visitTime.get(h.url) ?? 0
      if (h.lastVisitTime > cur) visitTime.set(h.url, h.lastVisitTime)
    }
  }

  return [...links]
    .sort((a, b) => {
      const am = a.url !== undefined ? mruRank.get(a.url) : undefined
      const bm = b.url !== undefined ? mruRank.get(b.url) : undefined
      if (am !== undefined || bm !== undefined) {
        if (am === undefined) return 1
        if (bm === undefined) return -1
        return am - bm
      }
      const av = (a.url ? visitTime.get(a.url) : 0) ?? 0
      const bv = (b.url ? visitTime.get(b.url) : 0) ?? 0
      if (av !== bv) return bv - av
      return (b.dateAdded ?? 0) - (a.dateAdded ?? 0)
    })
    .slice(0, 25)
}

async function loadExternalSources() {
  const seq = ++loadSeq
  const q = props.query.trim()
  const wantBookmarks = q
    ? props.settings.unifiedSearchBookmarks
    : props.settings.unifiedEmptyShowBookmarks
  const wantHistory = q
    ? props.settings.unifiedSearchHistory
    : props.settings.unifiedEmptyShowHistory
  const startTime = historyStartTime(props.settings.historyDays)

  const [bms, hist] = await Promise.all([
    wantBookmarks
      ? q
        ? searchNonTrashBookmarks(q)
            .then(hits =>
              rankSearchItems(
                hits.filter(h => Boolean(h.url)),
                q,
                h => ({ title: h.title, url: h.url, tieBreaker: h.dateAdded ?? 0 })
              ).slice(0, 25)
            )
            .catch(() => [])
        : loadRecentBookmarks()
      : Promise.resolve([]),
    wantHistory
      ? chrome.history
          .search({ text: q, maxResults: q ? 60 : 20, startTime })
          .then(hits => {
            const withUrl = hits.filter(h => Boolean(h.url))
            return q
              ? rankSearchItems(withUrl, q, h => ({
                  title: h.title,
                  url: h.url,
                  tieBreaker: (h.visitCount ?? 0) * 1000 + (h.lastVisitTime ?? 0) / 1e9,
                })).slice(0, 25)
              : withUrl.slice(0, 20)
          })
          .catch(() => [])
      : Promise.resolve([]),
  ])

  if (seq !== loadSeq) return
  bookmarkResults.value = bms
  historyResults.value = hist
}

type FlatRow =
  | { kind: 'tab'; tab: chrome.tabs.Tab; idx: number }
  | { kind: 'bookmark'; node: chrome.bookmarks.BookmarkTreeNode; idx: number }
  | { kind: 'history'; item: chrome.history.HistoryItem; idx: number }

const flatRows = computed<FlatRow[]>(() => {
  const out: FlatRow[] = []
  let idx = 0
  for (const tab of tabResults.value) out.push({ kind: 'tab', tab, idx: idx++ })
  for (const node of bookmarkResults.value) out.push({ kind: 'bookmark', node, idx: idx++ })
  for (const item of historyResults.value) out.push({ kind: 'history', item, idx: idx++ })
  return out
})

const bookmarkOffset = computed(() => tabResults.value.length)
const historyOffset = computed(() => tabResults.value.length + bookmarkResults.value.length)

function tabGroupBadge(tab: chrome.tabs.Tab): { title: string; color?: ChromeGroupColor } | null {
  if (tab.groupId !== UNGROUPED_ID) {
    const g = groupById.value.get(tab.groupId)
    if (g) return { title: g.title?.trim() || 'Group', color: g.color }
  }
  if (tab.id !== undefined && props.virtualGroupMap[tab.id]) {
    const sp = savedById.value.get(props.virtualGroupMap[tab.id])
    if (sp) return { title: sp.title, color: sp.color }
  }
  return null
}

function getResultCount(): number {
  return flatRows.value.length
}

function activateIndex(index: number): { kind: 'tab'; tabId: number } | { kind: 'url'; url: string } | null {
  const row = flatRows.value[index]
  if (!row) return null
  if (row.kind === 'tab' && row.tab.id !== undefined) {
    return { kind: 'tab', tabId: row.tab.id }
  }
  if (row.kind === 'bookmark' && row.node.url) {
    emit('openBookmarkUrl', row.node.url, false)
    return { kind: 'url', url: row.node.url }
  }
  if (row.kind === 'history' && row.item.url) {
    emit('openHistoryUrl', row.item.url, false)
    return { kind: 'url', url: row.item.url }
  }
  return null
}

defineExpose({ getResultCount, activateIndex, reload: loadExternalSources })

watch(
  () => props.activeIndex,
  async idx => {
    if (idx === undefined || idx < 0) return
    await nextTick()
    const el = containerRef.value?.querySelector(`[data-row-idx="${idx}"]`) as HTMLElement | null
    el?.scrollIntoView({ block: 'nearest' })
  }
)

watch(
  () => [
    props.query,
    props.settings.unifiedSearchBookmarks,
    props.settings.unifiedSearchHistory,
    props.settings.unifiedEmptyShowBookmarks,
    props.settings.unifiedEmptyShowHistory,
    props.settings.historyDays,
  ],
  () => void loadExternalSources(),
  { immediate: true }
)

function onBookmarkChanged() {
  void loadExternalSources()
}

function onStorageChanged(changes: Record<string, chrome.storage.StorageChange>, area: string) {
  if (area === 'local' && changes[STORAGE_KEYS.recentBookmarks]) {
    void loadExternalSources()
  }
}

onMounted(() => {
  chrome.bookmarks.onCreated.addListener(onBookmarkChanged)
  chrome.bookmarks.onRemoved.addListener(onBookmarkChanged)
  chrome.bookmarks.onChanged.addListener(onBookmarkChanged)
  chrome.storage.onChanged.addListener(onStorageChanged)
})

onUnmounted(() => {
  chrome.bookmarks.onCreated.removeListener(onBookmarkChanged)
  chrome.bookmarks.onRemoved.removeListener(onBookmarkChanged)
  chrome.bookmarks.onChanged.removeListener(onBookmarkChanged)
  chrome.storage.onChanged.removeListener(onStorageChanged)
})
</script>

<template>
  <div ref="containerRef" class="list-view">
    <template v-if="tabResults.length">
      <div class="section-label">
        <span>{{ isSearching ? 'Open tabs' : 'Recent tabs' }}</span>
        <span class="section-rule" aria-hidden="true" />
        <span class="section-count">{{ tabResults.length }}</span>
      </div>
      <div
        v-for="(tab, i) in tabResults"
        :key="`t_${tab.id}`"
        :data-row-idx="i"
        class="row"
        :class="{
          active: isTabActive(tab),
          discarded: tab.discarded,
          'search-focus': activeIndex === i,
        }"
        :title="`${tab.title || ''}\n${tab.url || ''}`"
        @mousedown.left="tab.id !== undefined && emit('activateTab', tab.id, $event)"
        @contextmenu.prevent="emit('tabContextMenu', tab, $event)"
      >
        <img
          v-if="getTabFaviconUrl(tab)"
          class="fav"
          :src="getTabFaviconUrl(tab)"
          alt=""
        />
        <svg v-else class="fav-fallback" viewBox="0 0 16 16" aria-hidden="true">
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
        <span class="title">{{ tab.title || tab.url || 'New tab' }}</span>
        <span v-if="shortHost(tab.url || tab.pendingUrl)" class="host">
          {{ shortHost(tab.url || tab.pendingUrl) }}
        </span>
        <span
          v-if="tabGroupBadge(tab)"
          class="group-chip"
          :style="{
            '--chip-color': tabGroupBadge(tab)?.color
              ? `var(--grp-${tabGroupBadge(tab)?.color})`
              : 'var(--accent)',
          }"
        >
          <span class="chip-bar" aria-hidden="true" />
          {{ tabGroupBadge(tab)?.title }}
        </span>
        <kbd v-if="activeIndex === i" class="action-kbd" aria-hidden="true">Switch ↵</kbd>
      </div>
    </template>

    <template v-if="bookmarkResults.length">
      <div class="section-label">
        <span>{{ isSearching ? 'Bookmarks' : 'Saved bookmarks' }}</span>
        <span class="section-rule" aria-hidden="true" />
        <span class="section-count">{{ bookmarkResults.length }}</span>
      </div>
      <div
        v-for="(node, i) in bookmarkResults"
        :key="`b_${node.id}`"
        :data-row-idx="bookmarkOffset + i"
        class="row"
        :class="{ 'search-focus': activeIndex === bookmarkOffset + i }"
        :title="node.url"
        @click="node.url && emit('openBookmarkUrl', node.url, false)"
        @auxclick.middle.prevent="node.url && emit('openBookmarkUrl', node.url, true)"
        @contextmenu.prevent="emit('bookmarkContextMenu', node, $event)"
      >
        <img class="fav" :src="getChromeFaviconUrl(node.url, 32)" alt="" />
        <span class="title">{{ node.title || node.url }}</span>
        <span v-if="shortHost(node.url)" class="host">{{ shortHost(node.url) }}</span>
        <kbd v-if="activeIndex === bookmarkOffset + i" class="action-kbd" aria-hidden="true">
          Open ↵
        </kbd>
      </div>
    </template>

    <template v-if="historyResults.length">
      <div class="section-label">
        <span>{{ isSearching ? 'History' : 'Recently visited' }}</span>
        <span class="section-rule" aria-hidden="true" />
        <span class="section-count">{{ historyResults.length }}</span>
      </div>
      <div
        v-for="(item, i) in historyResults"
        :key="`h_${item.id}`"
        :data-row-idx="historyOffset + i"
        class="row"
        :class="{ 'search-focus': activeIndex === historyOffset + i }"
        :title="item.url"
        @click="item.url && emit('openHistoryUrl', item.url, false)"
        @auxclick.middle.prevent="item.url && emit('openHistoryUrl', item.url, true)"
        @contextmenu.prevent="emit('historyContextMenu', item, $event)"
      >
        <img class="fav" :src="getChromeFaviconUrl(item.url, 32)" alt="" />
        <span class="title">{{ item.title || item.url }}</span>
        <span v-if="shortHost(item.url)" class="host">{{ shortHost(item.url) }}</span>
        <span class="time">{{ formatClockTime(item.lastVisitTime) }}</span>
        <kbd v-if="activeIndex === historyOffset + i" class="action-kbd" aria-hidden="true">
          Open ↵
        </kbd>
      </div>
    </template>

    <div v-if="flatRows.length === 0" class="empty">
      <div class="empty-well">
        <div class="empty-head">
          {{ isSearching ? 'No matching results' : 'Ready to search' }}
        </div>
        <div class="empty-sub">
          {{
            isSearching
              ? 'Check spelling or try searching by site domain.'
              : 'Type any title or URL to search open tabs, bookmarks, and history.'
          }}
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.list-view {
  flex: 1;
  overflow-y: auto;
  padding: 5px 0 14px;
}

.section-label {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px 5px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-muted);
}

.section-rule {
  flex: 1;
  height: 1px;
  background: var(--border);
}

.section-count {
  font-size: 10.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  padding: 0 6px;
  height: 17px;
  line-height: 17px;
  border-radius: 99px;
  background: var(--bg-subtle);
  box-shadow: inset 0 1px 1px rgba(0, 0, 0, 0.08);
  color: var(--text-muted);
}

.row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  height: var(--tab-h);
  padding: 0 9px;
  margin: 1.5px 7px;
  border: 1px solid transparent;
  border-radius: 8px;
  cursor: pointer;
  user-select: none;
  transition: background-color 0.1s ease, border-color 0.1s ease, box-shadow 0.1s ease;
}

.row:hover {
  background: color-mix(in srgb, var(--surface) 66%, var(--bg-hover));
  border-color: var(--border);
}

.row.active {
  background: color-mix(in srgb, var(--bg-active) 55%, var(--surface));
  border-color: color-mix(in srgb, var(--accent) 44%, var(--border-strong));
  box-shadow: var(--raise-shadow);
}

.row.discarded .title,
.row.discarded .fav {
  opacity: 0.56;
}

.row.discarded .title {
  font-style: italic;
}

.row.search-focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 1.5px var(--accent), var(--raise-shadow);
  background: var(--surface);
}

.row.active.search-focus {
  background: color-mix(in srgb, var(--bg-active) 70%, var(--surface));
}

.fav {
  width: var(--icon-size);
  height: var(--icon-size);
  border-radius: 3.5px;
  flex-shrink: 0;
  object-fit: contain;
}

.fav-fallback {
  width: var(--icon-size);
  height: var(--icon-size);
  color: var(--text-muted);
  flex-shrink: 0;
}

.title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row.active .title,
.row.search-focus .title {
  font-weight: 500;
}

.host {
  font-size: 11px;
  color: var(--text-muted);
  max-width: 115px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex-shrink: 0;
}

.group-chip {
  --chip-color: var(--accent);
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
  font-size: 11px;
  font-weight: 500;
  padding: 0 7px 0 5px;
  height: 20px;
  border-radius: 6px;
  border: 1px solid color-mix(in srgb, var(--chip-color) 50%, var(--border));
  background: var(--surface);
  box-shadow: var(--raise-shadow);
  color: var(--text);
  max-width: 110px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chip-bar {
  width: 3px;
  height: 10px;
  border-radius: 99px;
  background: var(--chip-color);
  flex-shrink: 0;
}

.time {
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--text-muted);
  flex-shrink: 0;
}

.action-kbd {
  display: inline-flex;
  align-items: center;
  height: 19px;
  padding: 0 6px;
  border-radius: 5px;
  border: 1px solid color-mix(in srgb, var(--accent) 55%, var(--border-strong));
  background: var(--surface);
  box-shadow: var(--kbd-shadow);
  color: var(--accent);
  font-size: 10px;
  font-weight: 600;
  flex-shrink: 0;
}

.empty {
  padding: 20px 12px;
}

.empty-well {
  padding: 26px 18px;
  border-radius: 12px;
  border: 1.5px dashed var(--border-strong);
  background: color-mix(in srgb, var(--bg-subtle) 55%, transparent);
  box-shadow: var(--well-shadow);
  text-align: center;
  color: var(--text-muted);
}

.empty-head {
  font-weight: 600;
  font-size: 13.5px;
  color: var(--text);
  margin-bottom: 4px;
}

.empty-sub {
  font-size: 12px;
  line-height: 1.48;
}
</style>
