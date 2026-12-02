<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { getChromeFaviconUrl } from '@/shared/storage'
import { shortHost } from '@/shared/format'
import { rankBookmarkResults } from '@/shared/search'
import {
  collectBookmarkFolders,
  computeBookmarkDropDestination,
  confirmDeleteBookmark,
  findBookmarkNode,
  getBookmarkAncestorIds,
  isRootBookmarkFolder,
  searchNonTrashBookmarks,
  stripTrashFolders,
  type BookmarkDropPosition,
  type BookmarkFolderOption,
} from '@/shared/bookmarks'
import SiteFavicon from './SiteFavicon.vue'

const props = defineProps<{
  query: string
  activeIndex?: number
  canBookmarkActiveTab?: boolean
}>()

const emit = defineEmits<{
  openUrl: [url: string, background: boolean]
  contextMenu: [node: chrome.bookmarks.BookmarkTreeNode, e: MouseEvent]
  panelContextMenu: [e: MouseEvent]
  addBookmark: [parentId: string]
  addFolder: [parentId: string]
  bookmarkActiveTab: [parentId: string]
  editBookmark: [node: chrome.bookmarks.BookmarkTreeNode]
  resultCount: [count: number]
}>()

const containerRef = ref<HTMLElement | null>(null)

interface FlatBookmark {
  node: chrome.bookmarks.BookmarkTreeNode
  level: number
  isFolder: boolean
  isRoot: boolean
}

const tree = ref<chrome.bookmarks.BookmarkTreeNode[]>([])
const searchResults = ref<chrome.bookmarks.BookmarkTreeNode[]>([])
const expanded = ref<Set<string>>(new Set(['1', '2']))
const revealedId = ref<string | null>(null)

const draggingId = ref<string | null>(null)
const dragOverId = ref<string | null>(null)
const dragPosition = ref<BookmarkDropPosition | null>(null)
let hoverExpandTimer: ReturnType<typeof setTimeout> | undefined
let revealTimer: ReturnType<typeof setTimeout> | undefined
let searchSeq = 0

async function runSearch(q: string) {
  const seq = ++searchSeq
  const trimmed = q.trim()
  if (!trimmed) {
    searchResults.value = []
    return
  }
  const hits = await searchNonTrashBookmarks(trimmed)
  if (seq !== searchSeq) return
  searchResults.value = rankBookmarkResults(hits, trimmed)
}

async function load() {
  tree.value = stripTrashFolders(await chrome.bookmarks.getTree())
  if (props.query.trim()) {
    await runSearch(props.query)
  }
}

function flatten(nodes: chrome.bookmarks.BookmarkTreeNode[], level = 0): FlatBookmark[] {
  const out: FlatBookmark[] = []
  for (const n of nodes) {
    if (n.id === '0') {
      if (n.children) out.push(...flatten(n.children, 0))
      continue
    }
    const isFolder = !n.url
    const isRoot = isRootBookmarkFolder(n)
    out.push({ node: n, level, isFolder, isRoot })
    if (isFolder && expanded.value.has(n.id) && n.children) {
      out.push(...flatten(n.children, level + 1))
    }
  }
  return out
}

const flatBookmarks = computed(() => flatten(tree.value))

const allFolderIds = computed(() => collectBookmarkFolders(tree.value).map(f => f.id))
const allExpanded = computed(
  () => allFolderIds.value.length > 0 && allFolderIds.value.every(id => expanded.value.has(id))
)

function getDefaultFolderId(): string {
  const folders = collectBookmarkFolders(tree.value)
  return folders[0]?.id ?? '1'
}

function getFolders(excludeSubtreeId?: string): BookmarkFolderOption[] {
  return collectBookmarkFolders(tree.value, excludeSubtreeId)
}

function expandFolder(id: string) {
  if (expanded.value.has(id)) return
  const next = new Set(expanded.value)
  next.add(id)
  expanded.value = next
}

function expandAll() {
  expanded.value = new Set(allFolderIds.value)
}

function collapseAll() {
  expanded.value = new Set()
}

function toggleFolder(id: string) {
  const next = new Set(expanded.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  expanded.value = next
}

async function revealBookmark(id: string) {
  const ancestors = getBookmarkAncestorIds(tree.value, id)
  if (ancestors) {
    const next = new Set(expanded.value)
    for (const aid of ancestors) next.add(aid)
    expanded.value = next
  }
  await nextTick()
  const el = containerRef.value?.querySelector(`[data-bm-id="${id}"]`) as HTMLElement | null
  el?.scrollIntoView({ block: 'center' })
  revealedId.value = id
  clearTimeout(revealTimer)
  revealTimer = setTimeout(() => {
    if (revealedId.value === id) revealedId.value = null
  }, 1500)
}

function deleteBookmark(node: chrome.bookmarks.BookmarkTreeNode) {
  void confirmDeleteBookmark(node)
}

function clearDragState() {
  clearTimeout(hoverExpandTimer)
  draggingId.value = null
  dragOverId.value = null
  dragPosition.value = null
}

function onDragStart(e: DragEvent, item: FlatBookmark) {
  if (item.isRoot) {
    e.preventDefault()
    return
  }
  draggingId.value = item.node.id
  e.dataTransfer?.setData('text/vberry-bookmark-id', item.node.id)
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
}

function onDragOver(e: DragEvent, target: FlatBookmark) {
  if (!e.dataTransfer?.types.includes('text/vberry-bookmark-id')) return
  const draggedNode = draggingId.value ? findBookmarkNode(tree.value, draggingId.value) : null
  if (!draggedNode || draggedNode.id === target.node.id) return

  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const ratio = (e.clientY - rect.top) / Math.max(1, rect.height)
  let pos: BookmarkDropPosition
  if (target.isRoot) {
    pos = 'into'
  } else if (target.isFolder) {
    if (ratio < 0.28) pos = 'before'
    else if (ratio > 0.72) pos = 'after'
    else pos = 'into'
  } else {
    pos = ratio < 0.5 ? 'before' : 'after'
  }

  const dest = computeBookmarkDropDestination(tree.value, draggedNode, target.node, pos)
  if (!dest) {
    if (dragOverId.value === target.node.id) {
      dragOverId.value = null
      dragPosition.value = null
    }
    return
  }

  e.preventDefault()
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
  dragOverId.value = target.node.id
  dragPosition.value = pos

  if (pos === 'into' && target.isFolder && !expanded.value.has(target.node.id)) {
    const folderId = target.node.id
    clearTimeout(hoverExpandTimer)
    hoverExpandTimer = setTimeout(() => {
      if (dragOverId.value === folderId && dragPosition.value === 'into') {
        expandFolder(folderId)
      }
    }, 550)
  } else {
    clearTimeout(hoverExpandTimer)
  }
}

function onDragLeave(targetId: string) {
  if (dragOverId.value === targetId) {
    clearTimeout(hoverExpandTimer)
    dragOverId.value = null
    dragPosition.value = null
  }
}

async function onDrop(e: DragEvent, target: FlatBookmark) {
  e.preventDefault()
  const rawId = e.dataTransfer?.getData('text/vberry-bookmark-id') || draggingId.value
  const pos = dragPosition.value
  clearDragState()
  if (!rawId || !pos) return

  const draggedNode = findBookmarkNode(tree.value, rawId)
  if (!draggedNode) return
  const dest = computeBookmarkDropDestination(tree.value, draggedNode, target.node, pos)
  if (!dest) return

  await chrome.bookmarks.move(draggedNode.id, dest).catch(() => {})
  if (pos === 'into') expandFolder(target.node.id)
}

function getResultCount(): number {
  return props.query.trim() ? searchResults.value.length : flatBookmarks.value.length
}

function activateIndex(index: number): boolean {
  if (props.query.trim()) {
    const item = searchResults.value[index]
    if (item?.url) {
      emit('openUrl', item.url, false)
      return true
    }
    return false
  }
  const flat = flatBookmarks.value[index]
  if (!flat) return false
  if (flat.isFolder) {
    toggleFolder(flat.node.id)
    return true
  }
  if (flat.node.url) {
    emit('openUrl', flat.node.url, false)
    return true
  }
  return false
}

defineExpose({
  getResultCount,
  activateIndex,
  getFolders,
  getDefaultFolderId,
  expandFolder,
  expandAll,
  collapseAll,
  revealBookmark,
})

watch(
  () => [props.query.trim(), searchResults.value.length, flatBookmarks.value.length] as const,
  ([q, srLen, flatLen]) => emit('resultCount', q ? srLen : flatLen),
  { immediate: true }
)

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
  () => props.query,
  q => {
    void runSearch(q)
  },
  { immediate: true }
)

onMounted(() => {
  void load()
  chrome.bookmarks.onCreated.addListener(load)
  chrome.bookmarks.onRemoved.addListener(load)
  chrome.bookmarks.onChanged.addListener(load)
  chrome.bookmarks.onMoved.addListener(load)
  chrome.bookmarks.onChildrenReordered?.addListener(load)
})

onUnmounted(() => {
  clearDragState()
  clearTimeout(revealTimer)
  chrome.bookmarks.onCreated.removeListener(load)
  chrome.bookmarks.onRemoved.removeListener(load)
  chrome.bookmarks.onChanged.removeListener(load)
  chrome.bookmarks.onMoved.removeListener(load)
  chrome.bookmarks.onChildrenReordered?.removeListener(load)
})
</script>

<template>
  <div class="bm-shell">
    <div class="bm-toolbar">
      <button
        type="button"
        class="tb-btn"
        title="Add a new bookmark"
        aria-label="Add bookmark"
        @click="emit('addBookmark', getDefaultFolderId())"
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
        <span>Bookmark</span>
      </button>
      <button
        v-if="canBookmarkActiveTab"
        type="button"
        class="tb-btn tb-accent"
        title="Save the current tab to bookmarks"
        @click="emit('bookmarkActiveTab', getDefaultFolderId())"
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path
            d="M4.5 2.5h7a1 1 0 0 1 1 1v10L8 11l-4.5 2.5v-10a1 1 0 0 1 1-1Z"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linejoin="round"
          />
        </svg>
        <span>Save tab</span>
      </button>
      <button
        type="button"
        class="tb-btn"
        title="Create a new bookmark folder"
        aria-label="New folder"
        @click="emit('addFolder', getDefaultFolderId())"
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path
            d="M2 4.5a1 1 0 0 1 1-1h3.2l1.3 1.5H13a1 1 0 0 1 1 1v5.5a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1Z"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linejoin="round"
          />
        </svg>
        <span>Folder</span>
      </button>
      <button
        type="button"
        class="tb-btn tb-icon"
        :title="allExpanded ? 'Collapse all folders' : 'Expand all folders'"
        :aria-label="allExpanded ? 'Collapse all folders' : 'Expand all folders'"
        @click="allExpanded ? collapseAll() : expandAll()"
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path
            v-if="allExpanded"
            d="m4.5 10.5 3.5-3.5 3.5 3.5M4.5 6h7"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
          <path
            v-else
            d="m4.5 5.5 3.5 3.5 3.5-3.5M4.5 11.5h7"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>
    </div>

    <div
      ref="containerRef"
      class="list-view"
      @contextmenu.self.prevent="emit('panelContextMenu', $event)"
    >
      <template v-if="query.trim()">
        <div v-if="searchResults.length === 0" class="empty">
          <div class="empty-well">No bookmarks match “{{ query.trim() }}”.</div>
        </div>
        <div
          v-for="(item, idx) in searchResults"
          :key="item.id"
          :data-row-idx="idx"
          :data-bm-id="item.id"
          class="row"
          :class="{ 'search-focus': activeIndex === idx }"
          :title="item.url"
          @click="item.url && emit('openUrl', item.url, false)"
          @auxclick.middle.prevent="item.url && emit('openUrl', item.url, true)"
          @contextmenu.prevent="emit('contextMenu', item, $event)"
        >
          <SiteFavicon class="fav" :src="getChromeFaviconUrl(item.url, 32)" />
          <span class="title">{{ item.title || item.url }}</span>
          <span v-if="shortHost(item.url)" class="host">{{ shortHost(item.url) }}</span>
          <button
            type="button"
            tabindex="-1"
            class="row-btn"
            title="Edit bookmark"
            aria-label="Edit bookmark"
            @mousedown.stop
            @click.stop="emit('editBookmark', item)"
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path
                d="M11.4 2.6a1.4 1.4 0 0 1 2 2L5.5 12.5 2.5 13.5l1-3Z"
                fill="none"
                stroke="currentColor"
                stroke-width="1.45"
                stroke-linejoin="round"
              />
            </svg>
          </button>
          <button
            type="button"
            tabindex="-1"
            class="row-btn del"
            title="Delete bookmark"
            aria-label="Delete bookmark"
            @mousedown.stop
            @click.stop="deleteBookmark(item)"
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path
                d="M4 4l8 8M12 4l-8 8"
                fill="none"
                stroke="currentColor"
                stroke-width="1.7"
                stroke-linecap="round"
              />
            </svg>
          </button>
        </div>
      </template>

      <template v-else>
        <div
          v-for="(item, idx) in flatBookmarks"
          :key="item.node.id"
          :data-row-idx="idx"
          :data-bm-id="item.node.id"
          class="row"
          :class="{
            'is-folder': item.isFolder,
            'search-focus': activeIndex === idx,
            revealed: revealedId === item.node.id,
            dragging: draggingId === item.node.id,
            'drop-before': dragOverId === item.node.id && dragPosition === 'before',
            'drop-into': dragOverId === item.node.id && dragPosition === 'into',
            'drop-after': dragOverId === item.node.id && dragPosition === 'after',
          }"
          :style="{ paddingLeft: `${9 + item.level * 16}px` }"
          :draggable="!item.isRoot"
          :title="item.node.url || item.node.title"
          @click="
            item.isFolder
              ? toggleFolder(item.node.id)
              : item.node.url && emit('openUrl', item.node.url, false)
          "
          @auxclick.middle.prevent="
            !item.isFolder && item.node.url && emit('openUrl', item.node.url, true)
          "
          @contextmenu.prevent="emit('contextMenu', item.node, $event)"
          @dragstart="onDragStart($event, item)"
          @dragover="onDragOver($event, item)"
          @dragleave="onDragLeave(item.node.id)"
          @drop="onDrop($event, item)"
          @dragend="clearDragState"
        >
          <span v-if="item.isFolder" class="folder-icon">
            <span class="folder-chev-well">
              <svg
                class="folder-chev"
                :class="{ open: expanded.has(item.node.id) }"
                viewBox="0 0 16 16"
                aria-hidden="true"
              >
                <path
                  d="m6 4 4 4-4 4"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.9"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            </span>
            <svg class="folder-glyph" viewBox="0 0 16 16" aria-hidden="true">
              <path
                d="M2 4.5a1 1 0 0 1 1-1h3.2l1.3 1.5H13a1 1 0 0 1 1 1v5.5a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1Z"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linejoin="round"
              />
            </svg>
          </span>
          <SiteFavicon v-else class="fav" :src="getChromeFaviconUrl(item.node.url, 32)" />
          <span class="title">{{ item.node.title || item.node.url || 'Untitled' }}</span>
          <span v-if="item.isFolder && item.node.children?.length" class="folder-count">
            {{ item.node.children.length }}
          </span>
          <span v-if="!item.isFolder && shortHost(item.node.url)" class="host">
            {{ shortHost(item.node.url) }}
          </span>
          <template v-if="!item.isRoot">
            <button
              type="button"
              tabindex="-1"
              class="row-btn"
              :title="item.isFolder ? 'Edit or move folder' : 'Edit bookmark'"
              :aria-label="item.isFolder ? 'Edit or move folder' : 'Edit bookmark'"
              @mousedown.stop
              @click.stop="emit('editBookmark', item.node)"
            >
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path
                  d="M11.4 2.6a1.4 1.4 0 0 1 2 2L5.5 12.5 2.5 13.5l1-3Z"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.45"
                  stroke-linejoin="round"
                />
              </svg>
            </button>
            <button
              type="button"
              tabindex="-1"
              class="row-btn del"
              :title="item.isFolder ? 'Delete folder' : 'Delete bookmark'"
              :aria-label="item.isFolder ? 'Delete folder' : 'Delete bookmark'"
              @mousedown.stop
              @click.stop="deleteBookmark(item.node)"
            >
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path
                  d="M4 4l8 8M12 4l-8 8"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.7"
                  stroke-linecap="round"
                />
              </svg>
            </button>
          </template>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.bm-shell {
  container-type: inline-size;
  container-name: bm-shell;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.bm-toolbar {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 6px 8px;
  border-bottom: 1px solid var(--border);
  background: color-mix(in srgb, var(--bg-subtle) 65%, var(--bg));
}

@container bm-shell (max-width: 274px) {
  .bm-toolbar {
    gap: 4px;
    padding: 5px 6px;
  }

  .tb-btn {
    padding: 0 7px;
  }

  .tb-btn:not(.tb-accent) span {
    display: none;
  }
}

.tb-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 27px;
  padding: 0 9px;
  border: 1px solid var(--border);
  border-radius: 7px;
  background: var(--surface);
  color: var(--text);
  box-shadow: var(--raise-shadow);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 0.1s ease, border-color 0.1s ease, box-shadow 0.1s ease,
    transform 0.08s ease;
}

.tb-btn svg {
  width: 12.5px;
  height: 12.5px;
  color: var(--text-muted);
  flex-shrink: 0;
}

.tb-btn:hover {
  border-color: var(--border-strong);
  box-shadow: var(--raise-shadow-hover);
}

.tb-btn:hover svg {
  color: var(--accent);
}

.tb-btn:active {
  transform: translateY(1px);
  box-shadow: var(--press-shadow);
}

.tb-btn.tb-accent {
  border-color: color-mix(in srgb, var(--accent) 45%, var(--border));
  color: var(--accent);
}

.tb-btn.tb-accent svg {
  color: var(--accent);
}

.tb-btn:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -1px;
}

.tb-icon {
  margin-left: auto;
  padding: 0 7px;
}

.list-view {
  flex: 1;
  overflow-y: auto;
  padding: 5px 0 16px;
}

.row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 7px;
  height: var(--tab-h);
  padding-right: 7px;
  margin: 1.5px 7px;
  border: 1px solid transparent;
  border-radius: 8px;
  cursor: pointer;
  user-select: none;
  transition: background-color 0.1s ease, border-color 0.1s ease, box-shadow 0.1s ease;
}

.row.is-folder .title {
  font-weight: 600;
}

.row:hover {
  background: color-mix(in srgb, var(--surface) 66%, var(--bg-hover));
  border-color: var(--border);
}

.row.search-focus,
.row.revealed {
  border-color: var(--accent);
  box-shadow: var(--raise-shadow);
  background: color-mix(in srgb, var(--bg-active) 72%, var(--surface));
}

.row.dragging {
  opacity: 0.4;
  border-style: dashed;
  border-color: var(--border-strong);
}

.row.drop-before {
  box-shadow: inset 0 2.5px 0 var(--accent);
}

.row.drop-before::after {
  content: '';
  position: absolute;
  left: 2px;
  top: -3px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--accent);
  pointer-events: none;
}

.row.drop-after {
  box-shadow: inset 0 -2.5px 0 var(--accent);
}

.row.drop-after::after {
  content: '';
  position: absolute;
  left: 2px;
  bottom: -3px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--accent);
  pointer-events: none;
}

.row.drop-into {
  border-color: var(--accent);
  box-shadow: inset 0 0 0 1.5px var(--accent), var(--well-shadow);
  background: color-mix(in srgb, var(--accent) 14%, var(--surface));
}

.folder-icon {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--text-muted);
  flex-shrink: 0;
}

.folder-chev-well {
  width: 16px;
  height: 16px;
  border-radius: 4px;
  border: 1px solid var(--border);
  background: var(--surface);
  box-shadow: var(--raise-shadow);
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.folder-chev {
  width: 10px;
  height: 10px;
  transition: transform 0.14s cubic-bezier(0.22, 1, 0.36, 1);
}

.folder-chev.open {
  transform: rotate(90deg);
  color: var(--accent);
}

.folder-glyph {
  width: var(--icon-size);
  height: var(--icon-size);
  color: var(--accent);
}

.folder-count {
  font-size: 10.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  padding: 0 5px;
  height: 16px;
  line-height: 16px;
  border-radius: 99px;
  background: var(--bg-subtle);
  color: var(--text-muted);
  flex-shrink: 0;
}

.row:hover .folder-count,
.row.search-focus .folder-count {
  display: none;
}

.fav {
  width: var(--icon-size);
  height: var(--icon-size);
  border-radius: 3.5px;
  flex-shrink: 0;
}

.title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.host {
  font-size: 11px;
  color: var(--text-muted);
  max-width: 100px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex-shrink: 0;
}

.row:hover .host,
.row.search-focus .host {
  display: none;
}

.row-btn {
  display: none;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text-muted);
  box-shadow: var(--raise-shadow);
  cursor: pointer;
  width: 23px;
  height: 23px;
  border-radius: 6px;
  align-items: center;
  justify-content: center;
  padding: 0;
  flex-shrink: 0;
  transition: border-color 0.1s ease, color 0.1s ease, transform 0.08s ease;
}

.row-btn svg {
  width: 12px;
  height: 12px;
}

.row:hover .row-btn,
.row.search-focus .row-btn {
  display: inline-flex;
}

.row-btn:hover {
  border-color: var(--border-strong);
  color: var(--text);
}

.row-btn:active {
  transform: translateY(1px);
  box-shadow: var(--press-shadow);
}

.row-btn.del:hover {
  color: var(--danger);
  border-color: color-mix(in srgb, var(--danger) 45%, var(--border));
  background: var(--danger-soft);
}

.empty {
  padding: 18px 12px;
}

.empty-well {
  padding: 24px 16px;
  border-radius: 11px;
  border: 1.5px dashed var(--border-strong);
  background: color-mix(in srgb, var(--bg-subtle) 55%, transparent);
  box-shadow: var(--well-shadow);
  text-align: center;
  color: var(--text-muted);
  font-size: 12.5px;
}
</style>
