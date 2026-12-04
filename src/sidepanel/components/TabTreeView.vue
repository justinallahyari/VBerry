<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import type { TreeTabNode } from '@/shared/types'
import { getTabFaviconUrl, shortHost } from '@/shared/format'
import {
  endTabDrag,
  isVBerryTabDrag,
  onTabDragEnd,
  readTabDragData,
  startTabDrag,
} from '../composables/tabDrag'
import SiteFavicon from './SiteFavicon.vue'

const props = defineProps<{
  nodes: TreeTabNode[]
  activeTabId: number | null
  selectedIds: Set<number>
  highlightedId?: number | null
  groupTitle: string
  isSavedEmpty?: boolean
  isFiltering?: boolean
  noNestedTabGap?: boolean
}>()

const emit = defineEmits<{
  activate: [tabId: number, e: MouseEvent]
  tabClick: [tabId: number, e: MouseEvent]
  close: [tabId: number]
  toggleFold: [tabId: number]
  toggleMute: [tab: chrome.tabs.Tab]
  newTab: []
  clearSearch: []
  contextMenu: [tab: chrome.tabs.Tab, e: MouseEvent]
  panelContextMenu: [e: MouseEvent]
  dropTab: [
    draggedId: number,
    targetId: number | null,
    position: 'before' | 'into' | 'after',
    draggedIds?: number[],
  ]
}>()

const containerRef = ref<HTMLElement | null>(null)
const visibleNodes = computed(() => props.nodes.filter(n => !n.hidden))

const draggingId = ref<number | null>(null)
const isDraggingUi = ref(false)
const dragOverId = ref<number | null>(null)
const dragPosition = ref<'before' | 'into' | 'after' | null>(null)
const dragOverEnd = ref(false)
let dragUiTimer: ReturnType<typeof setTimeout> | null = null

const draggedSubtreeSet = computed<Set<number>>(() => {
  const id = draggingId.value
  if (id === null) return new Set()
  const set = new Set<number>(props.selectedIds.has(id) ? props.selectedIds : [id])
  for (const node of props.nodes) {
    if (node.parentId !== undefined && set.has(node.parentId)) {
      set.add(node.id)
    }
  }
  return set
})

function scrollTabIntoView(tabId: number | null | undefined) {
  if (tabId === null || tabId === undefined) return
  void nextTick(() => {
    const el = containerRef.value?.querySelector(`[data-tab-id="${tabId}"]`) as HTMLElement | null
    el?.scrollIntoView({ block: 'nearest' })
  })
}

watch(() => props.highlightedId, scrollTabIntoView)
watch(
  () => props.activeTabId,
  id => {
    if (!props.isFiltering) scrollTabIntoView(id)
  }
)

function clearDragState() {
  if (dragUiTimer !== null) {
    clearTimeout(dragUiTimer)
    dragUiTimer = null
  }
  draggingId.value = null
  isDraggingUi.value = false
  dragOverId.value = null
  dragPosition.value = null
  dragOverEnd.value = false
}

function onDragEnd() {
  clearDragState()
  endTabDrag()
}

const stopDragEndSync = onTabDragEnd(clearDragState)

onUnmounted(() => {
  stopDragEndSync()
  if (dragUiTimer !== null) clearTimeout(dragUiTimer)
})

function isTabDrag(e: DragEvent): boolean {
  return isVBerryTabDrag(e, draggingId.value)
}

function onDragStart(e: DragEvent, node: TreeTabNode) {
  if (props.isFiltering) {
    e.preventDefault()
    return
  }
  const tabId = node.id
  draggingId.value = tabId
  const draggedIds =
    props.selectedIds.size > 1 && props.selectedIds.has(tabId) ? [...props.selectedIds] : [tabId]
  startTabDrag(
    e,
    { tabId, tabIds: draggedIds, windowId: node.tab.windowId },
    node.tab.url || node.tab.pendingUrl
  )
  if (dragUiTimer !== null) clearTimeout(dragUiTimer)
  dragUiTimer = setTimeout(() => {
    dragUiTimer = null
    if (draggingId.value !== null) isDraggingUi.value = true
  }, 0)
}

function onDragOver(e: DragEvent, tabId: number) {
  if (props.isFiltering || !isTabDrag(e)) return
  if (draggedSubtreeSet.value.has(tabId)) {
    dragOverId.value = null
    dragPosition.value = null
    dragOverEnd.value = false
    return
  }
  e.preventDefault()
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'

  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const ratio = (e.clientY - rect.top) / Math.max(1, rect.height)
  dragOverEnd.value = false
  dragOverId.value = tabId
  if (ratio < 0.28) dragPosition.value = 'before'
  else if (ratio > 0.72) dragPosition.value = 'after'
  else dragPosition.value = 'into'
}

function onDragLeave(e: DragEvent, tabId: number) {
  const row = e.currentTarget as HTMLElement | null
  if (row && e.relatedTarget instanceof Node && row.contains(e.relatedTarget)) return
  if (dragOverId.value === tabId) {
    dragOverId.value = null
    dragPosition.value = null
  }
}

function onDrop(e: DragEvent, targetId: number) {
  e.preventDefault()
  const payload = readTabDragData(e, draggingId.value)
  const pos = dragPosition.value ?? 'after'
  const invalid = draggedSubtreeSet.value.has(targetId)
  clearDragState()
  endTabDrag()
  if (!invalid && payload && payload.tabId !== targetId) {
    emit('dropTab', payload.tabId, targetId, pos, payload.tabIds)
  }
}

function onEndDragOver(e: DragEvent) {
  if (props.isFiltering || !isTabDrag(e)) return
  e.preventDefault()
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
  dragOverId.value = null
  dragPosition.value = null
  dragOverEnd.value = true
}

function onEndDragLeave(e: DragEvent) {
  const target = e.currentTarget as HTMLElement | null
  if (target && e.relatedTarget instanceof Node && target.contains(e.relatedTarget)) return
  dragOverEnd.value = false
}

function onEndDrop(e: DragEvent) {
  e.preventDefault()
  const payload = readTabDragData(e, draggingId.value)
  clearDragState()
  endTabDrag()
  if (payload) {
    emit('dropTab', payload.tabId, null, 'after', payload.tabIds)
  }
}

function isBelowLastRow(e: DragEvent): boolean {
  const rows = containerRef.value?.querySelectorAll('.tab-row')
  if (!rows || rows.length === 0) return true
  const lastRect = rows[rows.length - 1].getBoundingClientRect()
  return e.clientY >= lastRect.bottom - 1
}

function onContainerDragOver(e: DragEvent) {
  if (props.isFiltering || !isTabDrag(e) || !isBelowLastRow(e)) return
  onEndDragOver(e)
}

function onContainerDrop(e: DragEvent) {
  if (!dragOverEnd.value && !isBelowLastRow(e)) return
  onEndDrop(e)
}

function onAuxClick(e: MouseEvent, tabId: number) {
  if (e.button === 1) {
    e.preventDefault()
    emit('close', tabId)
  }
}
</script>

<template>
  <div
    ref="containerRef"
    class="tab-tree"
    :class="{ 'no-nested-gap': noNestedTabGap }"
    role="tree"
    :aria-label="`${groupTitle} tabs`"
    @contextmenu.self.prevent="emit('panelContextMenu', $event)"
    @dragover.self="onContainerDragOver"
    @dragleave.self="onEndDragLeave"
    @drop.self="onContainerDrop"
  >
    <div
      v-if="isSavedEmpty && nodes.length === 0"
      class="empty-state"
      :class="{ 'drop-end': dragOverEnd }"
      @dragover="onEndDragOver"
      @dragleave="onEndDragLeave"
      @drop="onEndDrop"
    >
      <div class="empty-well">
        <div class="empty-glyph" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <rect
              x="3.5"
              y="4.5"
              width="17"
              height="15"
              rx="3"
              fill="none"
              stroke="currentColor"
              stroke-width="1.6"
            />
            <path d="M3.5 9.5h17" fill="none" stroke="currentColor" stroke-width="1.5" />
            <path
              d="M12 12.5v4M10 14.5h4"
              fill="none"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linecap="round"
            />
          </svg>
        </div>
        <div class="empty-title">{{ groupTitle }} is ready</div>
        <p class="empty-sub">
          Open a tab here or drag any open tab onto this workspace to move its branch.
        </p>
        <button type="button" class="primary-btn" @click="emit('newTab')">
          Open tab in {{ groupTitle }}
        </button>
      </div>
    </div>

    <div
      v-else-if="nodes.length === 0"
      class="empty-state"
      :class="{ 'drop-end': dragOverEnd }"
      @dragover="onEndDragOver"
      @dragleave="onEndDragLeave"
      @drop="onEndDrop"
    >
      <div class="empty-well">
        <div class="empty-title">
          {{ isFiltering ? 'No matching tabs' : 'No open tabs here' }}
        </div>
        <p class="empty-sub">
          {{
            isFiltering
              ? 'Try a shorter term or switch to Unified Search in the dock to check bookmarks and history.'
              : 'Open a new tab to start a branch in this workspace.'
          }}
        </p>
        <div class="empty-actions">
          <button v-if="isFiltering" type="button" class="secondary-btn" @click="emit('clearSearch')">
            Clear filter
          </button>
          <button type="button" class="primary-btn" @click="emit('newTab')">Open new tab</button>
        </div>
      </div>
    </div>

    <template v-else>
      <div
        v-for="node in visibleNodes"
        :key="node.id"
        :data-tab-id="node.id"
        role="treeitem"
        :aria-level="node.level + 1"
        :aria-expanded="node.hasChildren ? !node.folded : undefined"
        :aria-selected="selectedIds.has(node.id) || node.isActive"
        :aria-current="node.isActive ? 'page' : undefined"
        class="tab-row"
        :class="{
          active: node.isActive,
          'active-ancestor': !node.isActive && node.folded && node.hasActiveDescendant,
          selected: selectedIds.has(node.id),
          'search-focus': highlightedId === node.id,
          discarded: node.tab.discarded,
          'is-folded': node.folded,
          'is-nested': node.level > 0,
          'can-drag': !isFiltering,
          dragging: isDraggingUi && draggedSubtreeSet.has(node.id),
          'drop-before': dragOverId === node.id && dragPosition === 'before',
          'drop-into': dragOverId === node.id && dragPosition === 'into',
          'drop-after': dragOverId === node.id && dragPosition === 'after',
        }"
        :style="{ '--level': node.level }"
        :draggable="!isFiltering"
        :title="`${node.tab.title || ''}\n${node.tab.url || ''}`"
        @mousedown.left="emit('activate', node.id, $event)"
        @click="emit('tabClick', node.id, $event)"
        @auxclick="onAuxClick($event, node.id)"
        @contextmenu.prevent="emit('contextMenu', node.tab, $event)"
        @dragstart="onDragStart($event, node)"
        @dragover="onDragOver($event, node.id)"
        @dragleave="onDragLeave($event, node.id)"
        @drop="onDrop($event, node.id)"
        @dragend="onDragEnd"
      >
        <template v-if="node.guides.length > 0">
          <span
            v-for="g in node.guides"
            :key="g.depth"
            class="tree-guide"
            :class="{
              'tree-elbow': g.isLeafElbow && g.continues,
              'tree-corner': g.isLeafElbow && !g.continues,
            }"
            :style="{ '--guide-depth': g.depth }"
          />
        </template>

        <!-- Tactile 6-Dot Drag Grip Signifier -->
        <span v-if="!isFiltering" class="drag-grip" aria-hidden="true">
          <svg viewBox="0 0 8 14">
            <circle cx="2" cy="3" r="1.05" fill="currentColor" />
            <circle cx="6" cy="3" r="1.05" fill="currentColor" />
            <circle cx="2" cy="7" r="1.05" fill="currentColor" />
            <circle cx="6" cy="7" r="1.05" fill="currentColor" />
            <circle cx="2" cy="11" r="1.05" fill="currentColor" />
            <circle cx="6" cy="11" r="1.05" fill="currentColor" />
          </svg>
        </span>

        <span class="fold-gutter">
          <button
            v-if="node.hasChildren"
            type="button"
            tabindex="-1"
            class="fold-btn"
            :class="{ folded: node.folded }"
            :title="node.folded ? 'Expand branch' : 'Fold branch'"
            :aria-label="node.folded ? 'Expand branch' : 'Fold branch'"
            :aria-expanded="!node.folded"
            @mousedown.stop
            @click.stop="emit('toggleFold', node.id)"
          >
            <svg
              class="chevron"
              :class="{ folded: node.folded }"
              viewBox="0 0 16 16"
              aria-hidden="true"
            >
              <path
                d="M4 6l4 4 4-4"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </button>
        </span>

        <div class="tab-icon-slot">
          <SiteFavicon class="favicon" :src="getTabFaviconUrl(node.tab)" lazy />
        </div>

        <span class="tab-title">{{ node.tab.title || node.tab.url || 'New tab' }}</span>

        <span v-if="shortHost(node.tab.url || node.tab.pendingUrl)" class="tab-host">
          {{ shortHost(node.tab.url || node.tab.pendingUrl) }}
        </span>

        <button
          v-if="node.folded && node.childCount > 0"
          type="button"
          class="branch-badge"
          :class="{ 'has-active': node.hasActiveDescendant }"
          :title="`${node.childCount} nested tab${node.childCount === 1 ? '' : 's'} hidden — click to expand`"
          :aria-label="`Expand ${node.childCount} nested ${node.childCount === 1 ? 'tab' : 'tabs'}`"
          @mousedown.stop
          @click.stop="emit('toggleFold', node.id)"
        >
          +{{ node.childCount }}
        </button>

        <kbd v-if="highlightedId === node.id" class="focus-kbd" aria-hidden="true">↵</kbd>

        <button
          v-if="node.tab.audible || node.tab.mutedInfo?.muted"
          type="button"
          tabindex="-1"
          class="icon-action"
          :class="{ muted: node.tab.mutedInfo?.muted }"
          :title="node.tab.mutedInfo?.muted ? 'Unmute tab' : 'Mute tab'"
          :aria-label="node.tab.mutedInfo?.muted ? 'Unmute tab' : 'Mute tab'"
          @mousedown.stop
          @click.stop="emit('toggleMute', node.tab)"
        >
          <svg v-if="node.tab.mutedInfo?.muted" viewBox="0 0 16 16" aria-hidden="true">
            <path
              d="M2.5 6.2h2.4L8.5 3v10L4.9 9.8H2.5Z"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linejoin="round"
            />
            <path
              d="m11 6 3 4m0-4-3 4"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
            />
          </svg>
          <svg v-else viewBox="0 0 16 16" aria-hidden="true">
            <path
              d="M2.5 6.2h2.4L8.5 3v10L4.9 9.8H2.5Z"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linejoin="round"
            />
            <path
              d="M11 5.5a3.6 3.6 0 0 1 0 5M12.8 3.8a6 6 0 0 1 0 8.4"
              fill="none"
              stroke="currentColor"
              stroke-width="1.4"
              stroke-linecap="round"
            />
          </svg>
        </button>

        <button
          type="button"
          tabindex="-1"
          class="close-btn"
          title="Close tab"
          :aria-label="`Close ${node.tab.title || 'tab'}`"
          @mousedown.stop
          @click.stop="emit('close', node.id)"
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path
              d="M4.2 4.2l7.6 7.6M11.8 4.2l-7.6 7.6"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
            />
          </svg>
        </button>
      </div>

      <div
        v-if="isDraggingUi"
        class="tree-drop-tail"
        :class="{ 'drop-end': dragOverEnd }"
        @dragover="onEndDragOver"
        @dragleave="onEndDragLeave"
        @drop="onEndDrop"
      >
        <span class="drop-tail-hint">Drop here to place at end</span>
      </div>
      <button
        v-else
        type="button"
        class="new-tab-row"
        :class="{ 'drop-end': dragOverEnd }"
        @click="emit('newTab')"
        @dragover="onEndDragOver"
        @dragleave="onEndDragLeave"
        @drop="onEndDrop"
      >
        <span class="new-tab-plus" aria-hidden="true">
          <svg class="plus-svg" viewBox="0 0 16 16">
            <path
              d="M8 3.2v9.6M3.2 8h9.6"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
            />
          </svg>
        </span>
        <span>New tab</span>
      </button>
    </template>
  </div>
</template>

<style scoped>
.tab-tree {
  --tree-indent: 14px;
  container-type: inline-size;
  container-name: tab-tree;
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  padding: 3px 0 12px;
}

.tab-row {
  --row-gap: var(--tab-gap, 1px);
  position: relative;
  display: flex;
  align-items: center;
  flex-shrink: 0;
  gap: 5px;
  height: var(--tab-h);
  padding-left: calc(5px + var(--level, 0) * var(--tree-indent));
  padding-right: 5px;
  margin: 0 5px;
  border: 1px solid transparent;
  border-radius: var(--r-sm);
  cursor: pointer;
  user-select: none;
  transition:
    background-color var(--dur-instant) var(--ease-snap),
    border-color var(--dur-instant) var(--ease-snap),
    padding-left var(--dur-fast) var(--ease-out);
}

.tab-tree.no-nested-gap .tab-row.is-nested {
  --row-gap: 1px;
}

.tab-row + .tab-row {
  margin-top: var(--row-gap);
}

.tab-row:hover {
  background: var(--bg-hover);
}

.tab-row.selected {
  background: var(--bg-selected);
  border-color: color-mix(in srgb, var(--accent) 42%, transparent);
}

.tab-row.active-ancestor {
  background: color-mix(in srgb, var(--bg-active) 55%, transparent);
  border-color: color-mix(in srgb, var(--accent) 26%, transparent);
}

/* Native Vivaldi flat active row — crisp tinted surface fill & semibold title */
.tab-row.active {
  background: var(--bg-active);
  border-color: color-mix(in srgb, var(--accent) 36%, transparent);
}

.tab-row.search-focus {
  border-color: var(--accent);
  background: var(--bg-active);
}

.tab-row.active.search-focus {
  border-color: var(--accent);
  background: var(--bg-selected);
}

.tab-row.dragging {
  opacity: 0.36;
  border-color: var(--border-strong);
}

/* Quiet upright unloaded tab state — readable without dashed box clutter */
.tab-row.discarded:not(.active):not(.search-focus) .tab-title {
  color: var(--text-muted);
}

.tab-row.discarded .favicon,
.tab-row.discarded .favicon-fallback {
  opacity: 0.48;
}

/* Precision Drop Affordances */
.tab-row.drop-before {
  box-shadow: inset 0 2.5px 0 var(--accent);
}

.tab-row.drop-before::after {
  content: '';
  position: absolute;
  left: 2px;
  top: -3px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 0 2px var(--bg);
  pointer-events: none;
}

.tab-row.drop-after {
  box-shadow: inset 0 -2.5px 0 var(--accent);
}

.tab-row.drop-after::after {
  content: '';
  position: absolute;
  left: 2px;
  bottom: -3px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 0 2px var(--bg);
  pointer-events: none;
}

.tab-row.drop-into {
  border-color: var(--accent);
  box-shadow: inset 0 0 0 1.5px var(--accent), var(--well-shadow);
  background: color-mix(in srgb, var(--accent) 14%, var(--surface));
}

.tab-row.drop-into::after {
  content: 'Nest';
  position: absolute;
  right: 8px;
  padding: 1px 6px;
  border-radius: var(--r-pill);
  background: var(--accent);
  color: var(--accent-text);
  font-size: 10px;
  font-weight: 600;
  pointer-events: none;
  animation: vb-pop-in var(--dur-instant) var(--ease-snap);
}

/* Recessed drop-at-end trough during drag */
.tree-drop-tail {
  position: relative;
  flex: 1 0 54px;
  margin: 6px 7px 0;
  padding: 10px;
  border-radius: 9px;
  border: 1.5px dashed var(--border-strong);
  background: color-mix(in srgb, var(--bg-subtle) 65%, transparent);
  box-shadow: var(--well-shadow);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  transition:
    border-color var(--dur-fast) var(--ease-snap),
    background-color var(--dur-fast) var(--ease-snap);
}

.drop-tail-hint {
  font-size: 11px;
  font-weight: 500;
  color: var(--text-muted);
  pointer-events: none;
}

.tree-drop-tail.drop-end {
  border-color: var(--accent);
  border-style: solid;
  background: color-mix(in srgb, var(--accent) 12%, var(--surface));
}

.tree-drop-tail.drop-end .drop-tail-hint {
  color: var(--accent);
  font-weight: 600;
}

.tree-drop-tail.drop-end::before {
  content: '';
  position: absolute;
  left: 6px;
  right: 6px;
  top: -2px;
  height: 2.5px;
  border-radius: 2px;
  background: var(--accent);
}

/* Clear 1.5px Tree Hierarchy Guides (continuous across any tab spacing) */
.tree-guide {
  position: absolute;
  left: calc((var(--guide-depth, 1) - 1) * var(--tree-indent) + 11px);
  top: calc(-1 * var(--row-gap) - 1px);
  bottom: -1px;
  width: 1.5px;
  background: color-mix(in srgb, var(--text-muted) 56%, var(--border-strong));
  pointer-events: none;
}

.tree-guide.tree-elbow::after {
  content: '';
  position: absolute;
  bottom: calc(var(--tab-h) / 2);
  left: 0;
  width: 8px;
  height: 1.5px;
  background: color-mix(in srgb, var(--text-muted) 56%, var(--border-strong));
}

.tree-guide.tree-corner {
  bottom: calc(50% - 0.75px);
  width: 8px;
  background: transparent;
  border-left: 1.5px solid color-mix(in srgb, var(--text-muted) 56%, var(--border-strong));
  border-bottom: 1.5px solid color-mix(in srgb, var(--text-muted) 56%, var(--border-strong));
  border-bottom-left-radius: 3px;
}

/* Subtle 6-Dot Drag Grip Handle */
.drag-grip {
  position: absolute;
  left: 1px;
  width: 7px;
  height: 14px;
  color: var(--text-muted);
  opacity: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  transition: opacity var(--dur-instant) var(--ease-snap);
}

.drag-grip svg {
  width: 6px;
  height: 12px;
}

.tab-row.can-drag:hover .drag-grip {
  opacity: 0.55;
}

.fold-gutter {
  width: 13px;
  height: 15px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

/* Always-discoverable quiet Vivaldi branch disclosure chevron */
.fold-btn {
  width: 13px;
  height: 15px;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--text-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  border-radius: var(--r-xs);
  opacity: 0.85;
  transition:
    opacity var(--dur-instant) var(--ease-snap),
    background-color var(--dur-instant) var(--ease-snap),
    color var(--dur-instant) var(--ease-snap);
}

.tab-row:hover .fold-btn,
.fold-btn.folded {
  opacity: 1;
}

.fold-btn.folded {
  color: var(--accent);
}

.fold-btn:hover {
  background: color-mix(in srgb, var(--text) 10%, transparent);
  color: var(--text);
}

.chevron {
  width: 11px;
  height: 11px;
  transition: transform var(--dur-fast) var(--ease-snap);
}

.chevron.folded {
  transform: rotate(-90deg);
}

.tab-icon-slot {
  width: var(--icon-size);
  height: var(--icon-size);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.favicon,
.favicon-fallback {
  width: var(--icon-size);
  height: var(--icon-size);
  border-radius: var(--r-xs);
  flex-shrink: 0;
  object-fit: contain;
  color: var(--text-muted);
}

.tab-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 450;
  line-height: 1.3;
  letter-spacing: -0.005em;
}

.tab-row.active .tab-title {
  color: var(--text);
  font-weight: 600;
}

/* Quiet inline domain hostname — shown only on wide panels so narrow rows stay crisp and compact */
.tab-host {
  display: none;
  font-family: var(--font);
  font-size: 11px;
  line-height: 1.35;
  color: var(--text-muted);
  max-width: 96px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex-shrink: 0;
}

.tab-row:hover .tab-host,
.tab-row.active .tab-host,
.tab-row.search-focus .tab-host {
  display: none;
}

/* Quiet clickable folded child counter */
.branch-badge {
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  padding: 1px 6px;
  border-radius: var(--r-sm);
  border: 1px solid transparent;
  background: var(--accent-soft);
  color: var(--accent);
  flex-shrink: 0;
  cursor: pointer;
  transition:
    background-color var(--dur-instant) var(--ease-snap),
    color var(--dur-instant) var(--ease-snap);
}

.branch-badge.has-active {
  background: var(--accent);
  color: var(--accent-text);
}

.branch-badge:hover {
  background: color-mix(in srgb, var(--accent) 24%, transparent);
  color: var(--accent);
}

.branch-badge.has-active:hover {
  background: var(--accent-hover);
  color: var(--accent-text);
}

.focus-kbd {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 18px;
  padding: 0 5px;
  border: 1px solid var(--border-strong);
  border-radius: var(--r-xs);
  background: var(--surface);
  font-size: 10px;
  font-weight: 600;
  color: var(--accent);
  flex-shrink: 0;
}

.icon-action,
.close-btn {
  border: none;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  width: max(22px, calc(var(--tab-ctrl-icon-size) + 10px));
  height: max(22px, calc(var(--tab-ctrl-icon-size) + 10px));
  border-radius: var(--r-sm);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  padding: 0;
  transition:
    background-color var(--dur-instant) var(--ease-snap),
    color var(--dur-instant) var(--ease-snap),
    opacity var(--dur-instant) var(--ease-snap);
}

.icon-action {
  color: var(--accent);
}

.icon-action.muted {
  color: var(--text-muted);
}

.icon-action svg,
.close-btn svg {
  width: var(--tab-ctrl-icon-size);
  height: var(--tab-ctrl-icon-size);
}

.close-btn {
  display: none;
}

.tab-row:hover .close-btn,
.tab-row.active .close-btn,
.tab-row.search-focus .close-btn {
  display: flex;
}

.close-btn:hover,
.icon-action:hover {
  background: color-mix(in srgb, var(--text) 10%, transparent);
  color: var(--text);
}

.close-btn:hover {
  color: var(--danger);
  background: var(--danger-soft);
}

/* Quiet flat Vivaldi New Tab action */
.new-tab-row {
  display: flex;
  align-items: center;
  flex-shrink: 0;
  gap: 8px;
  width: calc(100% - 12px);
  height: var(--tab-h);
  margin: 4px 6px 0;
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: var(--r-sm);
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  font-weight: 500;
  text-align: left;
  transition:
    background-color var(--dur-instant) var(--ease-snap),
    color var(--dur-instant) var(--ease-snap),
    border-color var(--dur-instant) var(--ease-snap);
}

.new-tab-plus {
  width: 18px;
  height: 18px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  transition: color var(--dur-instant) var(--ease-snap);
}

.plus-svg {
  width: 13px;
  height: 13px;
}

.new-tab-row:hover {
  background: var(--bg-hover);
  color: var(--text);
}

.new-tab-row:hover .new-tab-plus {
  color: var(--accent);
}

.new-tab-row.drop-end {
  border-color: var(--accent);
  box-shadow: inset 0 2px 0 var(--accent);
  background: var(--bg-active);
}

.empty-state.drop-end .empty-well {
  border-style: solid;
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 12%, var(--surface));
}

.branch-badge:focus-visible,
.new-tab-row:focus-visible,
.primary-btn:focus-visible,
.secondary-btn:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}

.empty-state {
  padding: 20px 12px;
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
}

.empty-well {
  width: 100%;
  padding: 20px 16px;
  border-radius: var(--r-md);
  border: 1px solid var(--border);
  background: var(--bg-subtle);
  text-align: center;
  color: var(--text-muted);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}

.empty-glyph {
  width: 34px;
  height: 34px;
  border-radius: var(--r-md);
  background: var(--surface);
  border: 1px solid var(--border);
  color: var(--accent);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 4px;
}

.empty-glyph svg {
  width: 18px;
  height: 18px;
}

.empty-title {
  font-weight: 600;
  font-size: 13.5px;
  color: var(--text);
}

.empty-sub {
  margin: 0 0 10px;
  max-width: 248px;
  font-size: 12px;
  line-height: 1.5;
}

.empty-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: center;
}

.primary-btn,
.secondary-btn {
  padding: 6px 12px;
  border-radius: var(--r-sm);
  border: 1px solid var(--border-strong);
  cursor: pointer;
  font-size: 12px;
  font-weight: 600;
  transition:
    background-color var(--dur-instant) var(--ease-snap),
    border-color var(--dur-instant) var(--ease-snap);
}

.primary-btn {
  background: var(--accent);
  color: var(--accent-text);
  border-color: transparent;
}

.primary-btn:hover {
  background: var(--accent-hover);
}

.secondary-btn {
  background: var(--surface);
  color: var(--text);
}

.secondary-btn:hover {
  background: var(--bg-hover);
}

/* Container-adaptive tree rhythm & hostname reveal */
@container tab-tree (max-width: 239px) {
  .tab-tree {
    --tree-indent: 12px;
  }

  .tab-row {
    margin: 0 4px;
    padding-left: calc(6px + var(--level, 0) * var(--tree-indent));
  }

  .tab-row + .tab-row {
    margin-top: var(--row-gap);
  }

  .new-tab-row {
    width: calc(100% - 8px);
    margin: 4px 4px 0;
  }
}

@container tab-tree (min-width: 380px) {
  .tab-host {
    display: inline-block;
  }
}

@container tab-tree (min-width: 420px) {
  .tab-tree {
    --tree-indent: 16px;
  }
}
</style>
