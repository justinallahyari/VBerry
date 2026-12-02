<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { SavedPanel } from '@/shared/types'
import { UNGROUPED_ID } from '@/shared/groups'
import type { SnapshotContextTarget } from './SnapshotsView.vue'

export interface WindowMenuTarget {
  id: number
  title: string
  tabCount: number
}

export type TabMenuState = {
  tab: chrome.tabs.Tab
  targetTabs: chrome.tabs.Tab[]
  otherWindows?: WindowMenuTarget[]
  x: number
  y: number
}

export type GroupMenuPayload =
  | { kind: 'ungrouped' }
  | { kind: 'native'; group: chrome.tabGroups.TabGroup }
  | { kind: 'saved'; panel: SavedPanel }

export type GroupMenuState = GroupMenuPayload & { x: number; y: number }

export type ItemMenuPayload =
  | { kind: 'bookmark'; node: chrome.bookmarks.BookmarkTreeNode; fromSearch?: boolean }
  | { kind: 'bookmark-panel' }
  | { kind: 'history'; item: chrome.history.HistoryItem }
  | { kind: 'session'; session: chrome.sessions.Session }
  | SnapshotContextTarget

export type ItemMenuState = ItemMenuPayload & { x: number; y: number }

const props = defineProps<{
  tabMenu: TabMenuState | null
  groupMenu: GroupMenuState | null
  itemMenu: ItemMenuState | null
  groups: chrome.tabGroups.TabGroup[]
  unmaterializedSavedPanels: SavedPanel[]
}>()

const emit = defineEmits<{
  tabAction: [action: string, target?: number | SavedPanel]
  groupAction: [action: string]
  itemAction: [action: string, target?: number | SavedPanel]
}>()

const tabMenuRef = ref<HTMLElement | null>(null)
const groupMenuRef = ref<HTMLElement | null>(null)
const itemMenuRef = ref<HTMLElement | null>(null)
const pos = ref<{ x: number; y: number }>({ x: 0, y: 0 })

async function positionMenu(anchor: { x: number; y: number } | null, elRef: typeof tabMenuRef) {
  if (!anchor) return
  pos.value = { x: anchor.x, y: anchor.y }
  await nextTick()
  const el = elRef.value
  if (!el) return
  // Measure unscaled offsetWidth/offsetHeight so pop-in transform doesn't under-measure & clip at bottom
  const w = el.offsetWidth
  const h = el.offsetHeight
  const pad = 8
  const maxX = Math.max(pad, window.innerWidth - w - pad)
  const x = anchor.x + w <= window.innerWidth - pad ? Math.max(pad, anchor.x) : maxX

  let y = anchor.y
  if (anchor.y + h > window.innerHeight - pad) {
    y = anchor.y - h >= pad ? anchor.y - h : Math.max(pad, window.innerHeight - h - pad)
  }
  pos.value = { x: Math.round(x), y: Math.round(y) }
  const firstItem = el.querySelector<HTMLButtonElement>('button[role="menuitem"]')
  firstItem?.focus({ preventScroll: true })
}

function onMenuKeyDown(e: KeyboardEvent) {
  const menuEl = e.currentTarget as HTMLElement | null
  if (!menuEl) return
  const items = Array.from(menuEl.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]'))
  if (!items.length) return
  const idx = items.indexOf(document.activeElement as HTMLButtonElement)
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    items[(idx + 1 + items.length) % items.length]?.focus()
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    items[(idx - 1 + items.length) % items.length]?.focus()
  } else if (e.key === 'Home') {
    e.preventDefault()
    items[0]?.focus()
  } else if (e.key === 'End') {
    e.preventDefault()
    items[items.length - 1]?.focus()
  } else if (e.key === 'Tab') {
    e.preventDefault()
    items[(idx + (e.shiftKey ? -1 : 1) + items.length) % items.length]?.focus()
  }
}

const groupTargets = computed<
  Array<{ key: string; label: string; pillColor: string; target: number | SavedPanel }>
>(() => [
  { key: 'ungrouped', label: 'Tabs (ungrouped)', pillColor: 'var(--accent)', target: UNGROUPED_ID },
  ...props.groups.map(g => ({
    key: `ng_${g.id}`,
    label: g.title || 'Group',
    pillColor: `var(--grp-${g.color})`,
    target: g.id,
  })),
  ...props.unmaterializedSavedPanels.map(sp => ({
    key: `sp_${sp.id}`,
    label: sp.title,
    pillColor: `var(--grp-${sp.color})`,
    target: sp,
  })),
])

const tabCount = computed(() => props.tabMenu?.targetTabs.length ?? 0)
const isMultiTab = computed(() => tabCount.value > 1)
const tabLabel = (singular: string, plural = `${singular} ${tabCount.value} tabs`) =>
  isMultiTab.value ? plural : singular

watch(
  () => props.tabMenu,
  m => void positionMenu(m, tabMenuRef)
)
watch(
  () => props.groupMenu,
  m => void positionMenu(m, groupMenuRef)
)
watch(
  () => props.itemMenu,
  m => void positionMenu(m, itemMenuRef)
)
</script>

<template>
  <!-- Tab Context Menu -->
  <div
    v-if="tabMenu"
    ref="tabMenuRef"
    class="ctx-menu"
    role="menu"
    aria-label="Tab actions"
    :style="{ left: `${pos.x}px`, top: `${pos.y}px` }"
    @click.stop
    @keydown="onMenuKeyDown"
  >
    <button
      v-if="!isMultiTab"
      type="button"
      role="menuitem"
      @click="emit('tabAction', 'new-child')"
    >
      New child tab
    </button>
    <button type="button" role="menuitem" @click="emit('tabAction', 'duplicate')">
      {{ tabLabel('Duplicate tab', `Duplicate ${tabCount} tabs`) }}
    </button>
    <button type="button" role="menuitem" @click="emit('tabAction', 'pin')">
      {{
        (isMultiTab ? tabMenu.targetTabs.every(t => t.pinned) : tabMenu.tab.pinned)
          ? tabLabel('Unpin tab', `Unpin ${tabCount} tabs`)
          : tabLabel('Pin tab', `Pin ${tabCount} tabs`)
      }}
    </button>
    <button type="button" role="menuitem" @click="emit('tabAction', 'mute')">
      {{
        (
          isMultiTab
            ? tabMenu.targetTabs.every(t => Boolean(t.mutedInfo?.muted))
            : Boolean(tabMenu.tab.mutedInfo?.muted)
        )
          ? tabLabel('Unmute tab', `Unmute ${tabCount} tabs`)
          : tabLabel('Mute tab', `Mute ${tabCount} tabs`)
      }}
    </button>
    <button type="button" role="menuitem" @click="emit('tabAction', 'discard')">
      {{ tabLabel('Unload tab', `Unload ${tabCount} tabs`) }}
    </button>
    <hr />
    <button type="button" role="menuitem" @click="emit('tabAction', 'indent')">
      {{ tabLabel('Indent under tab above', `Indent ${tabCount} tabs`) }}
    </button>
    <button type="button" role="menuitem" @click="emit('tabAction', 'outdent')">
      {{ tabLabel('Outdent one level', `Outdent ${tabCount} tabs`) }}
    </button>
    <hr />
    <div class="ctx-label">{{ tabLabel('Move to group', `Move ${tabCount} tabs to group`) }}</div>
    <button
      v-for="gt in groupTargets"
      :key="gt.key"
      type="button"
      role="menuitem"
      @click="emit('tabAction', 'move-group', gt.target)"
    >
      <span class="ctx-group-pill" :style="{ '--pill-color': gt.pillColor }">
        <span class="ctx-swatch" aria-hidden="true" />
        {{ gt.label }}
      </span>
    </button>
    <hr />
    <template v-if="tabMenu.otherWindows?.length">
      <div class="ctx-label">
        {{
          tabMenu.targetTabs.length > 1
            ? `Move ${tabMenu.targetTabs.length} tabs to window`
            : 'Move to window'
        }}
      </div>
      <button
        v-for="w in tabMenu.otherWindows"
        :key="`win_${w.id}`"
        type="button"
        role="menuitem"
        class="ctx-win-btn"
        :title="`${w.title} (${w.tabCount} ${w.tabCount === 1 ? 'tab' : 'tabs'})`"
        @click="emit('tabAction', 'move-window', w.id)"
      >
        <span class="ctx-win-title">{{ w.title }}</span>
        <span class="ctx-win-count">{{ w.tabCount }}</span>
      </button>
    </template>
    <button type="button" role="menuitem" @click="emit('tabAction', 'open-private')">
      {{
        tabMenu.targetTabs.length > 1
          ? `Open ${tabMenu.targetTabs.length} tabs in private window`
          : 'Open in private window'
      }}
    </button>
    <hr />
    <button
      v-if="tabMenu.targetTabs.length <= 1"
      type="button"
      role="menuitem"
      class="danger"
      @click="emit('tabAction', 'close-branch')"
    >
      Close branch
    </button>
    <button type="button" role="menuitem" class="danger" @click="emit('tabAction', 'close')">
      {{
        tabMenu.targetTabs.length > 1
          ? `Close ${tabMenu.targetTabs.length} tabs`
          : 'Close tab'
      }}
    </button>
  </div>

  <!-- Panel / Group Context Menu -->
  <div
    v-if="groupMenu"
    ref="groupMenuRef"
    class="ctx-menu"
    role="menu"
    aria-label="Group actions"
    :style="{ left: `${pos.x}px`, top: `${pos.y}px` }"
    @click.stop
    @keydown="onMenuKeyDown"
  >
    <button type="button" role="menuitem" @click="emit('groupAction', 'new-tab')">New tab</button>
    <button type="button" role="menuitem" @click="emit('groupAction', 'new-group')">
      New tab group…
    </button>
    <template v-if="groupMenu.kind !== 'ungrouped'">
      <hr />
      <button type="button" role="menuitem" @click="emit('groupAction', 'edit')">Edit group…</button>
      <button
        v-if="groupMenu.kind === 'native'"
        type="button"
        role="menuitem"
        @click="emit('groupAction', 'toggle-collapse')"
      >
        {{ groupMenu.group.collapsed ? 'Expand in browser tab bar' : 'Collapse in browser tab bar' }}
      </button>
    </template>
    <hr />
    <button type="button" role="menuitem" @click="emit('groupAction', 'expand-all')">
      Expand all branches
    </button>
    <button type="button" role="menuitem" @click="emit('groupAction', 'collapse-all')">
      Collapse all branches
    </button>
    <button type="button" role="menuitem" @click="emit('groupAction', 'sort-title')">
      Sort tabs by title
    </button>
    <button type="button" role="menuitem" @click="emit('groupAction', 'sort-url')">
      Sort tabs by URL
    </button>
    <button type="button" role="menuitem" @click="emit('groupAction', 'dedupe')">
      Close duplicate tabs
    </button>
    <hr />
    <button type="button" role="menuitem" @click="emit('groupAction', 'discard')">
      Unload inactive tabs
    </button>
    <button type="button" role="menuitem" @click="emit('groupAction', 'mute-all')">
      Mute or unmute all tabs
    </button>
    <button type="button" role="menuitem" @click="emit('groupAction', 'bookmark')">
      Bookmark all tabs
    </button>
    <button type="button" role="menuitem" @click="emit('groupAction', 'snapshot')">
      Save snapshot
    </button>
    <hr />
    <button
      v-if="groupMenu.kind !== 'ungrouped'"
      type="button"
      role="menuitem"
      @click="emit('groupAction', 'ungroup')"
    >
      Ungroup tabs
    </button>
    <button type="button" role="menuitem" class="danger" @click="emit('groupAction', 'close-all')">
      Close all tabs
    </button>
    <button
      v-if="groupMenu.kind === 'saved'"
      type="button"
      role="menuitem"
      class="danger"
      @click="emit('groupAction', 'delete-panel')"
    >
      Delete saved group
    </button>
  </div>

  <!-- Bookmarks / History / Snapshots Context Menu -->
  <div
    v-if="itemMenu"
    ref="itemMenuRef"
    class="ctx-menu"
    role="menu"
    aria-label="Item actions"
    :style="{ left: `${pos.x}px`, top: `${pos.y}px` }"
    @click.stop
    @keydown="onMenuKeyDown"
  >
    <template
      v-if="
        (itemMenu.kind === 'bookmark' && itemMenu.node.url) ||
        itemMenu.kind === 'history' ||
        (itemMenu.kind === 'session' && itemMenu.session.tab?.url) ||
        itemMenu.kind === 'snapshot-tab'
      "
    >
      <button
        v-if="itemMenu.kind === 'session'"
        type="button"
        role="menuitem"
        @click="emit('itemAction', 'restore-session')"
      >
        Reopen closed tab
      </button>
      <button type="button" role="menuitem" @click="emit('itemAction', 'open')">Open</button>
      <button type="button" role="menuitem" @click="emit('itemAction', 'open-bg')">
        Open in background
      </button>
      <hr />
      <div class="ctx-label">Open in group</div>
      <button
        v-for="gt in groupTargets"
        :key="`i_${gt.key}`"
        type="button"
        role="menuitem"
        @click="emit('itemAction', 'open-in-group', gt.target)"
      >
        <span class="ctx-group-pill" :style="{ '--pill-color': gt.pillColor }">
          <span class="ctx-swatch" aria-hidden="true" />
          {{ gt.label }}
        </span>
      </button>
      <hr />
      <template v-if="itemMenu.kind === 'bookmark'">
        <button type="button" role="menuitem" @click="emit('itemAction', 'edit-bookmark')">
          Edit bookmark…
        </button>
        <button type="button" role="menuitem" @click="emit('itemAction', 'move-bookmark')">
          Move to folder…
        </button>
        <button type="button" role="menuitem" @click="emit('itemAction', 'add-bookmark-below')">
          Add bookmark below…
        </button>
        <button
          v-if="itemMenu.fromSearch"
          type="button"
          role="menuitem"
          @click="emit('itemAction', 'reveal-bookmark')"
        >
          Show in folder
        </button>
      </template>
      <button type="button" role="menuitem" @click="emit('itemAction', 'copy-url')">Copy link</button>
      <template v-if="itemMenu.kind === 'bookmark'">
        <hr />
        <button
          type="button"
          role="menuitem"
          class="danger"
          @click="emit('itemAction', 'delete-bookmark')"
        >
          Delete bookmark
        </button>
      </template>
      <button
        v-if="itemMenu.kind === 'history'"
        type="button"
        role="menuitem"
        class="danger"
        @click="emit('itemAction', 'delete-history')"
      >
        Remove from history
      </button>
    </template>

    <template v-else-if="itemMenu.kind === 'bookmark' && !itemMenu.node.url">
      <button type="button" role="menuitem" @click="emit('itemAction', 'open-folder-tabs')">
        Open all in new tabs
      </button>
      <button type="button" role="menuitem" @click="emit('itemAction', 'open-folder-group')">
        Open all as tab group
      </button>
      <hr />
      <button type="button" role="menuitem" @click="emit('itemAction', 'add-bookmark-in-folder')">
        Add bookmark here…
      </button>
      <button
        type="button"
        role="menuitem"
        @click="emit('itemAction', 'bookmark-active-in-folder')"
      >
        Save current tab here
      </button>
      <button type="button" role="menuitem" @click="emit('itemAction', 'add-subfolder')">
        New subfolder…
      </button>
      <hr />
      <button type="button" role="menuitem" @click="emit('itemAction', 'sort-folder-title')">
        Sort by title
      </button>
      <button type="button" role="menuitem" @click="emit('itemAction', 'sort-folder-url')">
        Sort by URL
      </button>
      <template v-if="itemMenu.node.parentId && itemMenu.node.parentId !== '0'">
        <hr />
        <button type="button" role="menuitem" @click="emit('itemAction', 'edit-folder')">
          Edit or move folder…
        </button>
        <button
          type="button"
          role="menuitem"
          class="danger"
          @click="emit('itemAction', 'delete-bookmark')"
        >
          Delete folder
        </button>
      </template>
    </template>

    <template v-else-if="itemMenu.kind === 'bookmark-panel'">
      <button type="button" role="menuitem" @click="emit('itemAction', 'add-bookmark-root')">
        Add bookmark…
      </button>
      <button type="button" role="menuitem" @click="emit('itemAction', 'bookmark-active-root')">
        Save current tab
      </button>
      <button type="button" role="menuitem" @click="emit('itemAction', 'add-folder-root')">
        New folder…
      </button>
      <hr />
      <button type="button" role="menuitem" @click="emit('itemAction', 'expand-all-folders')">
        Expand all folders
      </button>
      <button type="button" role="menuitem" @click="emit('itemAction', 'collapse-all-folders')">
        Collapse all folders
      </button>
    </template>

    <template v-else-if="itemMenu.kind === 'snapshot'">
      <button type="button" role="menuitem" @click="emit('itemAction', 'snap-restore-new')">
        Restore in new window
      </button>
      <button type="button" role="menuitem" @click="emit('itemAction', 'snap-restore-here')">
        Restore in current window
      </button>
      <button type="button" role="menuitem" @click="emit('itemAction', 'snap-export-md')">
        Export Markdown
      </button>
      <hr />
      <button
        type="button"
        role="menuitem"
        class="danger"
        @click="emit('itemAction', 'snap-delete')"
      >
        Delete snapshot
      </button>
    </template>

    <template v-else-if="itemMenu.kind === 'session'">
      <button type="button" role="menuitem" @click="emit('itemAction', 'restore-session')">
        Reopen window
      </button>
    </template>

    <template v-else-if="itemMenu.kind === 'snapshot-window'">
      <button type="button" role="menuitem" @click="emit('itemAction', 'snap-restore-window-new')">
        Restore in new window
      </button>
      <button type="button" role="menuitem" @click="emit('itemAction', 'snap-restore-window-here')">
        Restore in current window
      </button>
    </template>

    <template v-else-if="itemMenu.kind === 'snapshot-group'">
      <button type="button" role="menuitem" @click="emit('itemAction', 'snap-restore-group')">
        Restore group here
      </button>
    </template>
  </div>
</template>

<style scoped>
.ctx-menu {
  position: fixed;
  min-width: 198px;
  max-width: calc(100vw - 16px);
  max-height: calc(100vh - 16px);
  overflow-y: auto;
  background: var(--surface);
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  padding: 5px;
  box-shadow: var(--shadow);
  z-index: 50;
  display: flex;
  flex-direction: column;
  gap: 1px;
  animation: vb-pop-in var(--dur-instant) var(--ease-out);
}

.ctx-menu button {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  padding: 6px 9px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  text-align: left;
  cursor: pointer;
  font-size: 12.5px;
  transition: background-color 0.08s ease, border-color 0.08s ease;
}

.ctx-menu button:hover,
.ctx-menu button:focus-visible {
  background: var(--bg-hover);
  border-color: var(--border);
  outline: none;
}

.ctx-menu button.danger {
  color: var(--danger);
}

.ctx-menu button.danger:hover,
.ctx-menu button.danger:focus-visible {
  background: var(--danger-soft);
  border-color: color-mix(in srgb, var(--danger) 35%, transparent);
}

.ctx-menu hr {
  border: none;
  border-top: 1px solid var(--border);
  margin: 4px 3px;
}

.ctx-label {
  padding: 4px 9px 2px;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-muted);
}

.ctx-group-pill {
  --pill-color: var(--accent);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 8px 2px 6px;
  border-radius: 6px;
  border: 1px solid color-mix(in srgb, var(--pill-color) 52%, var(--border));
  background: var(--bg);
  font-size: 12px;
  font-weight: 500;
  color: var(--text);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ctx-swatch {
  width: 3px;
  height: 11px;
  border-radius: 99px;
  background: var(--pill-color);
  flex-shrink: 0;
}

.ctx-win-btn {
  justify-content: space-between;
}

.ctx-win-title {
  max-width: 175px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ctx-win-count {
  font-size: 10.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  padding: 0 5px;
  border-radius: 99px;
  background: var(--bg-subtle);
  color: var(--text-muted);
  flex-shrink: 0;
}
</style>
