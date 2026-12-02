<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import type { SnapshotGroup, SnapshotTab, SnapshotWindow, VBerrySnapshot } from '@/shared/types'
import {
  downloadTextFile,
  loadSnapshots,
  saveSnapshots,
  STORAGE_KEYS,
  toArray,
} from '@/shared/storage'
import { getTargetWindowId } from '@/shared/env'
import { formatRelativeDateTime } from '@/shared/format'
import { captureSnapshot, requestRestoreSnapshot, restoreSnapshotGroup } from '@/shared/groups'
import { snapshotToMarkdown } from '@/shared/sidebery-import'

export type SnapshotContextTarget =
  | { kind: 'snapshot'; snapshot: VBerrySnapshot }
  | { kind: 'snapshot-window'; window: SnapshotWindow }
  | { kind: 'snapshot-group'; group: SnapshotGroup }
  | { kind: 'snapshot-tab'; tab: SnapshotTab }

const emit = defineEmits<{
  contextMenu: [target: SnapshotContextTarget, e: MouseEvent]
}>()

const snapshots = ref<VBerrySnapshot[]>([])
const expandedId = ref<string | null>(null)
const confirmDeleteId = ref<string | null>(null)
const busy = ref(false)
let confirmTimer: ReturnType<typeof setTimeout> | undefined

defineExpose({ reload: load })

function toggleExpand(id: string) {
  confirmDeleteId.value = null
  clearTimeout(confirmTimer)
  expandedId.value = expandedId.value === id ? null : id
}

function requestDeleteSnapshot(id: string) {
  confirmDeleteId.value = id
  clearTimeout(confirmTimer)
  confirmTimer = setTimeout(() => {
    if (confirmDeleteId.value === id) confirmDeleteId.value = null
  }, 4500)
}

function cancelDeleteSnapshot() {
  confirmDeleteId.value = null
  clearTimeout(confirmTimer)
}

async function load() {
  snapshots.value = await loadSnapshots()
}

async function takeSnapshot() {
  busy.value = true
  try {
    const snap = await captureSnapshot()
    await load()
    expandedId.value = snap.id
  } finally {
    busy.value = false
  }
}

function countTabs(snap: VBerrySnapshot): number {
  let n = 0
  for (const w of snap.windows) {
    n += w.pinned.length
    for (const g of w.groups) n += g.tabs.length
  }
  return n
}

async function restoreAll(snap: VBerrySnapshot, newWindow: boolean) {
  await requestRestoreSnapshot(snap, newWindow)
}

async function restoreWindow(win: SnapshotWindow, newWindow = true) {
  const singleWinSnap: VBerrySnapshot = {
    id: `win_${Date.now()}`,
    time: Date.now(),
    windows: [win],
  }
  await restoreAll(singleWinSnap, newWindow)
}

function countWindowTabs(win: SnapshotWindow): number {
  let n = win.pinned.length
  for (const g of win.groups) n += g.tabs.length
  return n
}

async function restoreGroup(group: SnapshotGroup) {
  const winId = await getTargetWindowId()
  if (winId >= 0) {
    await restoreSnapshotGroup(group, winId)
  }
}

function exportMd(snap: VBerrySnapshot) {
  downloadTextFile(`vberry-snapshot-${snap.id}.md`, snapshotToMarkdown(snap), 'text/markdown')
}

async function removeSnapshot(id: string) {
  cancelDeleteSnapshot()
  const next = snapshots.value.filter(s => s.id !== id)
  await saveSnapshots(next)
  snapshots.value = next
}

function openOptions() {
  void chrome.runtime.openOptionsPage()
}

function onStorageChanged(changes: Record<string, chrome.storage.StorageChange>, area: string) {
  if (area === 'local' && changes[STORAGE_KEYS.snapshots]) {
    snapshots.value = toArray<VBerrySnapshot>(changes[STORAGE_KEYS.snapshots].newValue)
  }
}

onMounted(() => {
  void load()
  chrome.storage?.onChanged?.addListener(onStorageChanged)
})

onUnmounted(() => {
  clearTimeout(confirmTimer)
  chrome.storage?.onChanged?.removeListener(onStorageChanged)
})
</script>

<template>
  <div class="snap-view">
    <div class="snap-toolbar">
      <button type="button" class="primary-btn" :disabled="busy" @click="takeSnapshot">
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path
            d="M8 3v10M3 8h10"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
          />
        </svg>
        <span>{{ busy ? 'Saving…' : 'Save snapshot' }}</span>
      </button>
      <button type="button" class="secondary-btn" @click="openOptions">Import backup</button>
    </div>

    <div v-if="snapshots.length === 0" class="empty">
      <div class="empty-well">
        <div class="empty-title">No snapshots saved yet</div>
        <p class="empty-sub">
          Capture open windows, groups, and nested tab trees anytime, or import a Sidebery backup.
        </p>
      </div>
    </div>

    <div
      v-for="snap in snapshots"
      :key="snap.id"
      class="snap-card"
      :class="{ expanded: expandedId === snap.id }"
    >
      <button
        type="button"
        class="snap-header"
        :aria-expanded="expandedId === snap.id"
        @click="toggleExpand(snap.id)"
        @contextmenu.prevent="emit('contextMenu', { kind: 'snapshot', snapshot: snap }, $event)"
      >
        <div class="snap-meta">
          <div class="snap-date">{{ formatRelativeDateTime(snap.time) }}</div>
          <div class="snap-info">
            <span class="meta-chip">
              {{ snap.windows.length }} {{ snap.windows.length === 1 ? 'window' : 'windows' }}
            </span>
            <span class="meta-chip">
              {{ countTabs(snap) }} {{ countTabs(snap) === 1 ? 'tab' : 'tabs' }}
            </span>
            <span v-if="snap.source === 'sidebery'" class="tag">Sidebery</span>
          </div>
        </div>
        <span class="chev-well" aria-hidden="true">
          <svg class="chev" :class="{ open: expandedId === snap.id }" viewBox="0 0 16 16">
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
      </button>

      <div v-if="expandedId === snap.id" class="snap-body">
        <div class="snap-actions">
          <button type="button" class="mini-btn accent-mini" @click="restoreAll(snap, true)">
            Restore in new window
          </button>
          <button type="button" class="mini-btn" @click="restoreAll(snap, false)">
            Restore here
          </button>
          <div class="snap-sub-actions">
            <button type="button" class="mini-ghost" @click="exportMd(snap)">
              Export Markdown
            </button>
            <template v-if="confirmDeleteId === snap.id">
              <button
                type="button"
                class="mini-ghost confirm-danger"
                @click="removeSnapshot(snap.id)"
              >
                Confirm delete
              </button>
              <button type="button" class="mini-ghost" @click="cancelDeleteSnapshot">Cancel</button>
            </template>
            <button
              v-else
              type="button"
              class="mini-ghost danger"
              @click="requestDeleteSnapshot(snap.id)"
            >
              Delete
            </button>
          </div>
        </div>

        <div v-for="(win, wi) in snap.windows" :key="wi" class="snap-win">
          <div
            class="win-head"
            @contextmenu.prevent="emit('contextMenu', { kind: 'snapshot-window', window: win }, $event)"
          >
            <span class="win-title">Window {{ wi + 1 }} ({{ countWindowTabs(win) }})</span>
            <button type="button" class="link-btn" @click="restoreWindow(win, true)">
              Restore window
            </button>
          </div>
          <div v-if="win.pinned.length" class="snap-group">
            <div class="snap-group-head">
              <span class="g-pill" style="--pill-color: var(--accent)">
                <span class="g-swatch" aria-hidden="true" />
                Pinned ({{ win.pinned.length }})
              </span>
            </div>
            <div
              v-for="(pt, pti) in win.pinned"
              :key="`p_${pti}`"
              class="snap-tab"
              style="padding-left: 12px"
              :title="pt.url"
              @contextmenu.prevent="emit('contextMenu', { kind: 'snapshot-tab', tab: pt }, $event)"
            >
              {{ pt.title || pt.url }}
            </div>
          </div>
          <div v-for="g in win.groups" :key="g.id" class="snap-group">
            <div
              class="snap-group-head"
              @contextmenu.prevent="emit('contextMenu', { kind: 'snapshot-group', group: g }, $event)"
            >
              <span
                class="g-pill"
                :style="{
                  '--pill-color': g.ungrouped ? 'var(--accent)' : `var(--grp-${g.color})`,
                }"
              >
                <span class="g-swatch" aria-hidden="true" />
                {{ g.title }} ({{ g.tabs.length }})
              </span>
              <button type="button" class="link-btn" @click="restoreGroup(g)">
                Restore group
              </button>
            </div>
            <div
              v-for="(t, ti) in g.tabs"
              :key="ti"
              class="snap-tab"
              :class="{ nested: t.level > 0 }"
              :style="{ paddingLeft: `${12 + t.level * 12}px`, '--snap-level': t.level }"
              :title="t.url"
              @contextmenu.prevent="emit('contextMenu', { kind: 'snapshot-tab', tab: t }, $event)"
            >
              {{ t.title || t.url }}
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.snap-view {
  flex: 1;
  overflow-y: auto;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.snap-toolbar {
  display: flex;
  gap: 7px;
}

.primary-btn,
.secondary-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 8px 12px;
  border-radius: 8px;
  border: 1px solid var(--border-strong);
  cursor: pointer;
  font-size: 12px;
  font-weight: 600;
  transition: background-color 0.1s ease, border-color 0.1s ease, box-shadow 0.1s ease,
    transform 0.08s ease;
}

.primary-btn {
  flex: 1.3;
  background: var(--accent);
  color: var(--accent-text);
  border-color: transparent;
  box-shadow: var(--accent-key-shadow);
}

.primary-btn svg {
  width: 13px;
  height: 13px;
}

.primary-btn:hover:not(:disabled) {
  background: var(--accent-hover);
}

.primary-btn:active:not(:disabled) {
  transform: translateY(1px);
  box-shadow: var(--press-shadow);
}

.primary-btn:disabled {
  opacity: 0.6;
  cursor: default;
}

.secondary-btn {
  flex: 1;
  background: var(--surface);
  color: var(--text);
  box-shadow: var(--raise-shadow);
}

.secondary-btn:hover {
  background: var(--bg-hover);
  box-shadow: var(--raise-shadow-hover);
}

.secondary-btn:active {
  transform: translateY(1px);
  box-shadow: var(--press-shadow);
}

.snap-card {
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface);
  box-shadow: var(--raise-shadow);
  overflow: hidden;
  transition: border-color 0.12s ease;
}

.snap-card.expanded {
  border-color: var(--border-strong);
}

.snap-header {
  width: 100%;
  border: none;
  background: transparent;
  text-align: left;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 11px;
  cursor: pointer;
  transition: background-color 0.1s ease;
}

.snap-header:hover {
  background: color-mix(in srgb, var(--bg-hover) 60%, transparent);
}

.snap-header:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}

.snap-date {
  font-weight: 600;
  font-size: 12.5px;
  color: var(--text);
}

.snap-info {
  margin-top: 4px;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--text-muted);
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
}

.meta-chip {
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--bg-subtle);
  border: 1px solid var(--border);
  font-weight: 500;
}

.chev-well {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--bg);
  box-shadow: var(--raise-shadow);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.chev {
  width: 13px;
  height: 13px;
  color: var(--text-muted);
  transition: transform 0.14s cubic-bezier(0.22, 1, 0.36, 1), color 0.12s ease;
}

.chev.open {
  transform: rotate(90deg);
  color: var(--accent);
}

.tag {
  padding: 1px 7px;
  border-radius: 5px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 10.5px;
  font-weight: 600;
}

.snap-body {
  border-top: 1px solid var(--border);
  padding: 10px 11px;
  background: var(--bg);
  box-shadow: var(--well-shadow);
}

.snap-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-bottom: 10px;
}

.snap-sub-actions {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding-top: 4px;
}

.mini-btn {
  padding: 5px 9px;
  font-size: 11px;
  font-weight: 600;
  border-radius: 6px;
  border: 1px solid var(--border-strong);
  background: var(--surface);
  color: var(--text);
  box-shadow: var(--raise-shadow);
  cursor: pointer;
  transition: background-color 0.1s ease, border-color 0.1s ease, transform 0.08s ease;
}

.mini-btn:hover {
  background: var(--bg-hover);
}

.mini-btn:active {
  transform: translateY(1px);
  box-shadow: var(--press-shadow);
}

.mini-btn.accent-mini {
  background: var(--accent);
  border-color: transparent;
  color: var(--accent-text);
  box-shadow: var(--accent-key-shadow);
}

.mini-btn.accent-mini:hover {
  background: var(--accent-hover);
}

.mini-ghost {
  padding: 3.5px 7px;
  font-size: 11px;
  font-weight: 550;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  transition: background-color 0.1s ease, border-color 0.1s ease, color 0.1s ease;
}

.mini-ghost:hover {
  background: var(--surface);
  border-color: var(--border);
  color: var(--text);
}

.mini-ghost.danger {
  color: var(--danger);
}

.mini-ghost.danger:hover {
  background: var(--danger-soft);
  border-color: color-mix(in srgb, var(--danger) 42%, transparent);
}

.mini-ghost.confirm-danger {
  background: var(--danger);
  border-color: transparent;
  color: var(--danger-text);
  font-weight: 600;
}

.mini-ghost.confirm-danger:hover {
  filter: brightness(0.92);
}

.primary-btn:focus-visible,
.secondary-btn:focus-visible,
.mini-btn:focus-visible,
.mini-ghost:focus-visible,
.link-btn:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}

.snap-group {
  margin-bottom: 8px;
}

.snap-group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  margin-bottom: 4px;
}

.g-pill {
  --pill-color: var(--accent);
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  max-width: 100%;
  padding: 2px 8px 2px 6px;
  border-radius: 6px;
  border: 1px solid color-mix(in srgb, var(--pill-color) 52%, var(--border));
  background: var(--surface);
  box-shadow: var(--raise-shadow);
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.g-swatch {
  width: 3px;
  height: 11px;
  border-radius: 99px;
  background: var(--pill-color);
  flex-shrink: 0;
}

.link-btn {
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--accent);
  box-shadow: var(--raise-shadow);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  padding: 2px 7px;
  border-radius: 5px;
  flex-shrink: 0;
}

.link-btn:hover {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.snap-tab {
  position: relative;
  font-size: 11.5px;
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 2.5px 0;
}

.snap-tab.nested::before {
  content: '';
  position: absolute;
  left: calc(6px + (var(--snap-level, 1) - 1) * 12px);
  top: 0;
  bottom: 0;
  width: 1.5px;
  background: var(--border-strong);
}

.win-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin: 6px 0 6px;
  padding-bottom: 4px;
  border-bottom: 1px solid var(--border);
}

.win-title {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-muted);
}

.empty {
  padding: 12px 2px;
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

.empty-title {
  font-weight: 600;
  font-size: 13.5px;
  color: var(--text);
  margin-bottom: 4px;
}

.empty-sub {
  margin: 0 auto;
  max-width: 240px;
  font-size: 12px;
  line-height: 1.48;
}
</style>
