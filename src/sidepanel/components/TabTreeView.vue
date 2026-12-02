<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import type { TreeTabNode } from '@/shared/types'
import { getTabFaviconUrl } from '@/shared/format'
import {
  endTabDrag,
  isVBerryTabDrag,
  onTabDragEnd,
  readTabDragData,
  startTabDrag,
} from '../composables/tabDrag'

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
  // props.nodes is guaranteed DFS pre-order, so one pass captures every descendant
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
  // Defer DOM swap one macrotask so Chromium captures the drag ghost synchronously first,
  // without stalling when Vivaldi throttles requestAnimationFrame in unfocused panels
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
  // Ignore synthetic dragleave fired when pointer moves into a child span/button inside the row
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
      <div class="empty-title">{{ groupTitle }} is empty</div>
      <p class="empty-sub">
        Open a tab here or drag existing tabs onto the {{ groupTitle }} pill above.
      </p>
      <button type="button" class="primary-btn" @click="emit('newTab')">
        Open tab in {{ groupTitle }}
      </button>
    </div>

    <div
      v-else-if="nodes.length === 0"
      class="empty-state"
      :class="{ 'drop-end': dragOverEnd }"
      @dragover="onEndDragOver"
      @dragleave="onEndDragLeave"
      @drop="onEndDrop"
    >
      <div class="empty-title">
        {{ isFiltering ? 'No matching tabs' : 'No open tabs here' }}
      </div>
      <p class="empty-sub">
        {{
          isFiltering
            ? 'Try a shorter search term or switch to Unified Search.'
            : 'Start a fresh tab in this workspace.'
        }}
      </p>
      <div class="empty-actions">
        <button v-if="isFiltering" type="button" class="secondary-btn" @click="emit('clearSearch')">
          Clear search
        </button>
        <button type="button" class="primary-btn" @click="emit('newTab')">Open new tab</button>
      </div>
    </div>

    <template v-else>
      <div
        v-for="node in visibleNodes"
        :key="node.id"
        :data-tab-id="node.id"
        class="tab-row"
        :class="{
          active: node.isActive,
          'active-ancestor': !node.isActive && node.folded && node.hasActiveDescendant,
          selected: selectedIds.has(node.id),
          'search-focus': highlightedId === node.id,
          discarded: node.tab.discarded,
          'is-folded': node.folded,
          dragging: isDraggingUi && draggedSubtreeSet.has(node.id),
          'drop-before': dragOverId === node.id && dragPosition === 'before',
          'drop-into': dragOverId === node.id && dragPosition === 'into',
          'drop-after': dragOverId === node.id && dragPosition === 'after',
        }"
        :style="{ paddingLeft: `${6 + node.level * 16}px` }"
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
            :style="{ left: `${(g.depth - 1) * 16 + 15}px` }"
          />
        </template>

        <div
          class="tab-icon-slot"
          :class="{ 'has-children': node.hasChildren, folded: node.folded }"
        >
          <img
            v-if="getTabFaviconUrl(node.tab)"
            class="favicon"
            :src="getTabFaviconUrl(node.tab)"
            alt=""
            loading="lazy"
          />
          <svg v-else class="favicon-fallback" viewBox="0 0 16 16" aria-hidden="true">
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

          <button
            v-if="node.hasChildren"
            type="button"
            tabindex="-1"
            class="fold-btn"
            :title="node.folded ? 'Expand branch' : 'Fold branch'"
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
                stroke-width="1.9"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </button>
        </div>

        <span class="tab-title">{{ node.tab.title || node.tab.url || 'New tab' }}</span>

        <span
          v-if="node.folded && node.childCount > 0"
          class="branch-badge"
          :class="{ 'has-active': node.hasActiveDescendant }"
          :title="`${node.childCount} nested tab${node.childCount === 1 ? '' : 's'} hidden — click to expand`"
          @mousedown.stop
          @click.stop="emit('toggleFold', node.id)"
        >
          +{{ node.childCount }}
        </span>

        <button
          v-if="node.tab.audible || node.tab.mutedInfo?.muted"
          type="button"
          tabindex="-1"
          class="icon-action"
          :class="{ muted: node.tab.mutedInfo?.muted }"
          :title="node.tab.mutedInfo?.muted ? 'Unmute tab' : 'Mute tab'"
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
          @mousedown.stop
          @click.stop="emit('close', node.id)"
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path
              d="M4 4l8 8M12 4l-8 8"
              fill="none"
              stroke="currentColor"
              stroke-width="1.75"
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
      />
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
        <svg class="plus-svg" viewBox="0 0 16 16" aria-hidden="true">
          <path
            d="M8 3v10M3 8h10"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linecap="round"
          />
        </svg>
        <span>New tab</span>
      </button>
    </template>
  </div>
</template>

<style scoped>
.tab-tree {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  padding: 5px 0 18px;
}

.tab-row {
  position: relative;
  display: flex;
  align-items: center;
  flex-shrink: 0;
  gap: 6px;
  height: var(--tab-h);
  padding-right: 5px;
  margin: 1px 6px;
  border-radius: 7px;
  cursor: pointer;
  user-select: none;
  transition: background-color 0.1s ease;
}

.tab-row:hover {
  background: var(--bg-hover);
}

.tab-row.selected {
  background: var(--bg-selected);
}

.tab-row.active-ancestor {
  background: color-mix(in srgb, var(--bg-active) 55%, transparent);
}

.tab-row.active-ancestor::before {
  content: '';
  position: absolute;
  left: 0;
  top: 7px;
  bottom: 7px;
  width: 3px;
  border-radius: 0 3px 3px 0;
  background: color-mix(in srgb, var(--accent) 60%, transparent);
}

.tab-row.active {
  background: var(--bg-active);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 24%, transparent);
}

.tab-row.active::before {
  content: '';
  position: absolute;
  left: 0;
  top: 4px;
  bottom: 4px;
  width: 3px;
  border-radius: 0 3px 3px 0;
  background: var(--accent);
}

.tab-row.search-focus {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
  background: var(--bg-selected);
}

.tab-row.active.search-focus {
  background: var(--bg-active);
}

.tab-row.dragging {
  opacity: 0.45;
}

.tab-row.discarded .tab-title,
.tab-row.discarded .favicon,
.tab-row.discarded .favicon-fallback {
  opacity: 0.56;
}

.tab-row.drop-before {
  box-shadow: inset 0 2px 0 var(--accent);
}

.tab-row.drop-after {
  box-shadow: inset 0 -2px 0 var(--accent);
}

.tab-row.drop-into {
  outline: 1.5px solid var(--accent);
  background: var(--bg-selected);
}

.tree-drop-tail {
  position: relative;
  flex: 1 0 44px;
  margin: 0 6px;
  padding-top: 2px;
  border-radius: 7px;
}

.tree-drop-tail.drop-end::before {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  height: 2px;
  border-radius: 2px;
  background: var(--accent);
}

.tree-guide {
  position: absolute;
  top: -1px;
  bottom: -1px;
  width: 1px;
  background: var(--border-strong);
  pointer-events: none;
}

.tree-guide.tree-elbow::after {
  content: '';
  position: absolute;
  top: 50%;
  left: 0;
  width: 6px;
  height: 1px;
  background: var(--border-strong);
}

.tree-guide.tree-corner {
  bottom: 50%;
  width: 7px;
  background: transparent;
  border-left: 1px solid var(--border-strong);
  border-bottom: 1px solid var(--border-strong);
  border-bottom-left-radius: 4px;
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
  border-radius: 5px;
  opacity: 0;
  pointer-events: none;
  box-shadow: var(--shadow-sm);
  transition: opacity 0.1s ease, background-color 0.1s ease;
}

.tab-row:hover .tab-icon-slot.has-children .fold-btn,
.tab-icon-slot.has-children.folded .fold-btn {
  opacity: 1;
  pointer-events: auto;
}

.tab-icon-slot.has-children.folded .fold-btn {
  background: var(--bg-subtle);
  border-color: var(--border);
}

.tab-row:hover .tab-icon-slot.has-children .favicon,
.tab-row:hover .tab-icon-slot.has-children .favicon-fallback,
.tab-icon-slot.has-children.folded .favicon,
.tab-icon-slot.has-children.folded .favicon-fallback {
  opacity: 0;
}

.fold-btn:hover {
  background: var(--bg-hover);
  border-color: var(--accent);
  color: var(--accent);
}

.chevron {
  width: var(--tab-ctrl-icon-size);
  height: var(--tab-ctrl-icon-size);
  transition: transform 0.12s ease;
}

.chevron.folded {
  transform: rotate(-90deg);
}

.favicon {
  width: var(--icon-size);
  height: var(--icon-size);
  border-radius: 3px;
  flex-shrink: 0;
  object-fit: contain;
  transition: opacity 0.1s ease;
}

.favicon-fallback {
  width: var(--icon-size);
  height: var(--icon-size);
  color: var(--text-muted);
  flex-shrink: 0;
  transition: opacity 0.1s ease;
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
  font-weight: 500;
}

.branch-badge {
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  padding: 1px 6px;
  border-radius: 99px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--accent);
  flex-shrink: 0;
  cursor: pointer;
}

.branch-badge.has-active {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-text);
}

.branch-badge:hover {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent);
}

.icon-action,
.close-btn {
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  width: max(23px, calc(var(--tab-ctrl-icon-size) + 11px));
  height: max(23px, calc(var(--tab-ctrl-icon-size) + 11px));
  border-radius: 5px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  padding: 0;
  transition: background-color 0.1s ease, border-color 0.1s ease, color 0.1s ease;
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
}

.close-btn:hover {
  color: var(--danger);
  border-color: var(--danger-soft);
  background: var(--danger-soft);
}

.new-tab-row {
  display: flex;
  align-items: center;
  flex-shrink: 0;
  gap: 7px;
  width: calc(100% - 12px);
  height: var(--tab-h);
  margin: 4px 6px 0;
  padding: 0 8px;
  border: 1px dashed transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  text-align: left;
  transition: background-color 0.1s ease, color 0.1s ease, border-color 0.1s ease;
}

.plus-svg {
  width: calc(var(--icon-size) - 1px);
  height: calc(var(--icon-size) - 1px);
  flex-shrink: 0;
}

.new-tab-row:hover {
  background: var(--bg-subtle);
  border-color: var(--border);
  color: var(--text);
}

.new-tab-row.drop-end {
  box-shadow: inset 0 2px 0 var(--accent);
}

.empty-state.drop-end {
  outline: 1.5px dashed var(--accent);
  outline-offset: -8px;
  border-radius: 10px;
  background: var(--bg-selected);
}

.new-tab-row:focus-visible,
.primary-btn:focus-visible,
.secondary-btn:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}

.empty-state {
  padding: 36px 20px;
  text-align: center;
  color: var(--text-muted);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}

.empty-title {
  font-weight: 600;
  font-size: 13.5px;
  color: var(--text);
}

.empty-sub {
  margin: 0 0 8px;
  max-width: 240px;
  font-size: 12px;
  line-height: 1.45;
}

.empty-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: center;
}

.primary-btn,
.secondary-btn {
  padding: 6px 13px;
  border-radius: 7px;
  border: 1px solid var(--border);
  cursor: pointer;
  font-size: 12px;
  font-weight: 500;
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
</style>
