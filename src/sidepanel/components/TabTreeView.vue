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

        <div
          class="tab-icon-slot"
          :class="{ 'has-children': node.hasChildren, folded: node.folded }"
        >
          <SiteFavicon class="favicon" :src="getTabFaviconUrl(node.tab)" lazy />

          <button
            v-if="node.hasChildren"
            type="button"
            tabindex="-1"
            class="fold-btn"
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
  --tree-indent: 16px;
  container-type: inline-size;
  container-name: tab-tree;
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  padding: 6px 0 18px;
}

.tab-row {
  position: relative;
  display: flex;
  align-items: center;
  flex-shrink: 0;
  gap: 6px;
  height: var(--tab-h);
  padding-left: calc(9px + var(--level, 0) * var(--tree-indent));
  padding-right: 6px;
  margin: 1.5px 7px;
  border: 1px solid transparent;
  border-radius: 8px;
  cursor: pointer;
  user-select: none;
  transition:
    background-color var(--dur-instant) var(--ease-snap),
    border-color var(--dur-instant) var(--ease-snap),
    box-shadow var(--dur-fast) var(--ease-snap),
    padding-left var(--dur-fast) var(--ease-out);
}

.tab-row:hover {
  background: color-mix(in srgb, var(--surface) 66%, var(--bg-hover));
  border-color: var(--border);
}

.tab-row.selected {
  background: color-mix(in srgb, var(--accent) 13%, var(--bg));
  border-color: color-mix(in srgb, var(--accent) 44%, transparent);
  border-style: dashed;
}

.tab-row.active-ancestor {
  background: color-mix(in srgb, var(--bg-active) 65%, var(--surface));
  border-color: color-mix(in srgb, var(--accent) 32%, var(--border));
}

/* Raised tactile active tab plate — unmistakably distinct from flat multi-select */
.tab-row.active {
  background: var(--surface);
  border-color: color-mix(in srgb, var(--accent) 62%, var(--border-strong));
  border-style: solid;
  box-shadow: var(--raise-shadow);
}

.tab-row.search-focus {
  border-color: var(--accent);
  border-style: solid;
  box-shadow: var(--raise-shadow);
  background: color-mix(in srgb, var(--bg-active) 72%, var(--surface));
}

.tab-row.active.search-focus {
  background: color-mix(in srgb, var(--bg-active) 82%, var(--surface));
}

.tab-row.dragging {
  opacity: 0.36;
  border-style: dashed;
  border-color: var(--border-strong);
}

/* Unloaded / sleeping tab signifier */
.tab-row.discarded:not(.active):not(:hover) {
  border-style: dashed;
  border-color: color-mix(in srgb, var(--border) 65%, transparent);
}

.tab-row.discarded .tab-title,
.tab-row.discarded .favicon,
.tab-row.discarded .favicon-fallback {
  opacity: 0.56;
}

.tab-row.discarded .tab-title {
  font-style: italic;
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

/* Tactile Tree Hierarchy Guides */
.tree-guide {
  position: absolute;
  left: calc((var(--guide-depth, 1) - 1) * var(--tree-indent) + 16px);
  top: -2px;
  bottom: -2px;
  width: 1.5px;
  background: color-mix(in srgb, var(--border-strong) 80%, transparent);
  pointer-events: none;
}

.tree-guide.tree-elbow::after {
  content: '';
  position: absolute;
  top: 50%;
  left: 0;
  width: 7px;
  height: 1.5px;
  background: color-mix(in srgb, var(--border-strong) 80%, transparent);
}

.tree-guide.tree-corner {
  bottom: 50%;
  width: 8px;
  background: transparent;
  border-left: 1.5px solid color-mix(in srgb, var(--border-strong) 80%, transparent);
  border-bottom: 1.5px solid color-mix(in srgb, var(--border-strong) 80%, transparent);
  border-bottom-left-radius: 5px;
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

.tab-icon-slot {
  position: relative;
  width: max(24px, var(--icon-size), calc(var(--tab-ctrl-icon-size) + 12px));
  height: max(24px, var(--icon-size), calc(var(--tab-ctrl-icon-size) + 12px));
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

/* Raised tactile fold disclosure button */
.fold-btn {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  padding: 0;
  border: 1px solid var(--border-strong);
  background: var(--surface);
  color: var(--text);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  border-radius: 6px;
  opacity: 0;
  pointer-events: none;
  box-shadow: var(--raise-shadow);
  transition:
    opacity var(--dur-instant) var(--ease-snap),
    background-color var(--dur-instant) var(--ease-snap),
    border-color var(--dur-instant) var(--ease-snap),
    transform var(--dur-instant) var(--ease-snap);
}

.tab-row:hover .tab-icon-slot.has-children .fold-btn,
.tab-icon-slot.has-children.folded .fold-btn {
  opacity: 1;
  pointer-events: auto;
}

.tab-icon-slot.has-children.folded .fold-btn {
  background: var(--surface);
  border-color: color-mix(in srgb, var(--accent) 55%, var(--border-strong));
  color: var(--accent);
}

.tab-row:hover .tab-icon-slot.has-children .favicon,
.tab-row:hover .tab-icon-slot.has-children .favicon-fallback,
.tab-icon-slot.has-children.folded .favicon,
.tab-icon-slot.has-children.folded .favicon-fallback {
  opacity: 0;
}

.fold-btn:hover {
  border-color: var(--accent);
  color: var(--accent);
  box-shadow: var(--raise-shadow-hover);
}

.fold-btn:active {
  transform: translateY(1px) scale(0.95);
  box-shadow: var(--press-shadow);
}

.chevron {
  width: var(--tab-ctrl-icon-size);
  height: var(--tab-ctrl-icon-size);
  transition: transform var(--dur-fast) var(--ease-snap);
}

.chevron.folded {
  transform: rotate(-90deg);
}

.favicon,
.favicon-fallback {
  width: var(--icon-size);
  height: var(--icon-size);
  border-radius: 3.5px;
  flex-shrink: 0;
  object-fit: contain;
  color: var(--text-muted);
  transition: opacity var(--dur-instant) var(--ease-snap);
}

.tab-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  letter-spacing: -0.005em;
}

.tab-row.active .tab-title {
  color: var(--text);
  font-weight: 600;
}

/* Container-adaptive inline domain hostname (revealed on wide sidebars >= 330px) */
.tab-host {
  display: none;
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-muted);
  opacity: 0.78;
  max-width: 118px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex-shrink: 0;
}

/* Raised clickable folded branch pill */
.branch-badge {
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  padding: 1px 7px;
  border-radius: var(--r-pill);
  border: 1px solid color-mix(in srgb, var(--accent) 45%, var(--border-strong));
  background: var(--surface);
  color: var(--accent);
  box-shadow: var(--raise-shadow);
  flex-shrink: 0;
  cursor: pointer;
  transition:
    background-color var(--dur-instant) var(--ease-snap),
    border-color var(--dur-instant) var(--ease-snap),
    transform var(--dur-instant) var(--ease-snap);
}

.branch-badge.has-active {
  background: var(--accent);
  border-color: transparent;
  color: var(--accent-text);
  box-shadow: var(--accent-key-shadow);
}

.branch-badge:hover {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent);
}

.branch-badge:active {
  transform: translateY(1px) scale(0.95);
  box-shadow: var(--press-shadow);
}

.focus-kbd {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 18px;
  padding: 0 5px;
  border: 1px solid var(--border-strong);
  border-radius: 4px;
  background: var(--surface);
  box-shadow: var(--kbd-shadow);
  font-size: 10px;
  font-weight: 600;
  color: var(--accent);
  flex-shrink: 0;
}

.icon-action,
.close-btn {
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  width: max(23px, calc(var(--tab-ctrl-icon-size) + 11px));
  height: max(23px, calc(var(--tab-ctrl-icon-size) + 11px));
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  padding: 0;
  transition:
    background-color var(--dur-instant) var(--ease-snap),
    border-color var(--dur-instant) var(--ease-snap),
    color var(--dur-instant) var(--ease-snap),
    box-shadow var(--dur-instant) var(--ease-snap),
    transform var(--dur-instant) var(--ease-snap),
    opacity var(--dur-instant) var(--ease-snap);
}

.icon-action {
  color: var(--accent);
  background: var(--surface);
  border-color: var(--border);
  box-shadow: var(--raise-shadow);
}

.icon-action.muted {
  color: var(--text-muted);
  background: var(--bg-subtle);
  box-shadow: var(--well-shadow);
}

.icon-action svg,
.close-btn svg {
  width: var(--tab-ctrl-icon-size);
  height: var(--tab-ctrl-icon-size);
}

.close-btn {
  opacity: 0;
}

.tab-row:hover .close-btn,
.tab-row.active .close-btn,
.tab-row.search-focus .close-btn {
  opacity: 1;
}

.close-btn:hover,
.icon-action:hover {
  background: var(--surface);
  border-color: var(--border-strong);
  color: var(--text);
  box-shadow: var(--raise-shadow);
}

.close-btn:hover {
  color: var(--danger);
  border-color: color-mix(in srgb, var(--danger) 45%, var(--border));
  background: var(--danger-soft);
}

.close-btn:active,
.icon-action:active {
  transform: translateY(1px) scale(0.92);
  box-shadow: var(--press-shadow);
}

/* Recessed dashed New Tab slot that raises into a key on hover */
.new-tab-row {
  display: flex;
  align-items: center;
  flex-shrink: 0;
  gap: 8px;
  width: calc(100% - 14px);
  height: var(--tab-h);
  margin: 6px 7px 0;
  padding: 0 9px;
  border: 1px dashed var(--border-strong);
  border-radius: 8px;
  background: color-mix(in srgb, var(--bg-subtle) 50%, transparent);
  color: var(--text-muted);
  cursor: pointer;
  font-weight: 500;
  text-align: left;
  transition:
    background-color var(--dur-fast) var(--ease-snap),
    color var(--dur-fast) var(--ease-snap),
    border-color var(--dur-fast) var(--ease-snap),
    box-shadow var(--dur-fast) var(--ease-snap),
    transform var(--dur-instant) var(--ease-snap);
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
  border-style: solid;
  border-color: var(--border-strong);
  background: var(--surface);
  color: var(--text);
  box-shadow: var(--raise-shadow);
}

.new-tab-row:hover .new-tab-plus {
  color: var(--accent);
}

.new-tab-row:active {
  transform: translateY(1px) scale(0.99);
  box-shadow: var(--press-shadow);
}

.new-tab-row.drop-end {
  border-style: solid;
  border-color: var(--accent);
  box-shadow: inset 0 2.5px 0 var(--accent);
  background: color-mix(in srgb, var(--accent) 12%, var(--surface));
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
  padding: 22px 18px;
  border-radius: 12px;
  border: 1.5px dashed var(--border-strong);
  background: color-mix(in srgb, var(--bg-subtle) 55%, transparent);
  box-shadow: var(--well-shadow);
  text-align: center;
  color: var(--text-muted);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}

.empty-glyph {
  width: 38px;
  height: 38px;
  border-radius: 10px;
  background: var(--surface);
  border: 1px solid var(--border);
  box-shadow: var(--raise-shadow);
  color: var(--accent);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 4px;
}

.empty-glyph svg {
  width: 20px;
  height: 20px;
}

.empty-title {
  font-weight: 650;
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
  padding: 7px 14px;
  border-radius: 8px;
  border: 1px solid var(--border-strong);
  cursor: pointer;
  font-size: 12px;
  font-weight: 600;
  transition:
    background-color var(--dur-instant) var(--ease-snap),
    border-color var(--dur-instant) var(--ease-snap),
    box-shadow var(--dur-instant) var(--ease-snap),
    transform var(--dur-instant) var(--ease-snap);
}

.primary-btn {
  background: var(--accent);
  color: var(--accent-text);
  border-color: transparent;
  box-shadow: var(--accent-key-shadow);
}

.primary-btn:hover {
  background: var(--accent-hover);
}

.primary-btn:active {
  transform: translateY(1px) scale(0.98);
  box-shadow: var(--press-shadow);
}

.secondary-btn {
  background: var(--surface);
  color: var(--text);
  box-shadow: var(--raise-shadow);
}

.secondary-btn:hover {
  background: var(--bg-hover);
  box-shadow: var(--raise-shadow-hover);
}

.secondary-btn:active {
  transform: translateY(1px) scale(0.98);
  box-shadow: var(--press-shadow);
}

/* Container-adaptive tree rhythm & hostname reveal */
@container tab-tree (max-width: 239px) {
  .tab-tree {
    --tree-indent: 12px;
  }

  .tab-row {
    margin: 1px 4px;
    padding-left: calc(6px + var(--level, 0) * var(--tree-indent));
  }

  .new-tab-row {
    width: calc(100% - 8px);
    margin: 5px 4px 0;
  }
}

@container tab-tree (min-width: 330px) {
  .tab-host {
    display: inline-block;
  }
}

@container tab-tree (min-width: 380px) {
  .tab-tree {
    --tree-indent: 18px;
  }
}
</style>
