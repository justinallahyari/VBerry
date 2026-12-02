<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue'
import { getChromeFaviconUrl } from '@/shared/storage'
import { formatClockTime, shortHost } from '@/shared/format'
import { historyStartTime, rankHistoryResults } from '@/shared/search'
import SiteFavicon from './SiteFavicon.vue'

const props = defineProps<{
  query: string
  activeIndex?: number
  historyDays: number
}>()

const emit = defineEmits<{
  openUrl: [url: string, background: boolean]
  contextMenu: [item: chrome.history.HistoryItem, e: MouseEvent]
  sessionContextMenu: [session: chrome.sessions.Session, e: MouseEvent]
  resultCount: [count: number]
}>()

const containerRef = ref<HTMLElement | null>(null)
const recentlyClosed = ref<chrome.sessions.Session[]>([])
const historyItems = ref<chrome.history.HistoryItem[]>([])
let loadSeq = 0

async function load() {
  const seq = ++loadSeq
  const q = props.query.trim()
  const startTime = historyStartTime(props.historyDays)
  const [sessions, hist] = await Promise.all([
    chrome.sessions.getRecentlyClosed({ maxResults: 10 }).catch(() => []),
    chrome.history.search({ text: q, maxResults: 80, startTime }),
  ])
  if (seq !== loadSeq) return
  recentlyClosed.value = sessions
  historyItems.value = q ? rankHistoryResults(hist, q) : hist
  emit('resultCount', historyItems.value.length)
}

function getResultCount(): number {
  return historyItems.value.length
}

function activateIndex(index: number): boolean {
  const item = historyItems.value[index]
  if (item?.url) {
    emit('openUrl', item.url, false)
    return true
  }
  return false
}

defineExpose({ reload: load, getResultCount, activateIndex })

watch(
  () => props.activeIndex,
  async idx => {
    if (idx === undefined || idx < 0) return
    await nextTick()
    const el = containerRef.value?.querySelector(`[data-row-idx="${idx}"]`) as HTMLElement | null
    el?.scrollIntoView({ block: 'nearest' })
  }
)

async function restoreSession(sessionId?: string) {
  if (!sessionId) return
  await chrome.sessions.restore(sessionId)
  await load()
}

watch(() => [props.query, props.historyDays], load)
onMounted(load)
</script>

<template>
  <div ref="containerRef" class="list-view">
    <template v-if="!query.trim() && recentlyClosed.length">
      <div class="section-label">
        <span>Recently closed</span>
        <span class="section-rule" aria-hidden="true" />
        <span class="section-count">{{ recentlyClosed.length }}</span>
      </div>
      <div
        v-for="(s, idx) in recentlyClosed"
        :key="s.tab?.sessionId || s.window?.sessionId || idx"
        class="row closed-row"
        @click="restoreSession(s.tab?.sessionId || s.window?.sessionId)"
        @contextmenu.prevent="emit('sessionContextMenu', s, $event)"
      >
        <SiteFavicon v-if="s.tab" class="fav" :src="getChromeFaviconUrl(s.tab.url, 32)" />
        <svg v-else class="win-icon" viewBox="0 0 16 16" aria-hidden="true">
          <rect
            x="2"
            y="3"
            width="12"
            height="10"
            rx="2"
            fill="none"
            stroke="currentColor"
            stroke-width="1.45"
          />
          <path d="M2 6h12" fill="none" stroke="currentColor" stroke-width="1.35" />
        </svg>
        <span class="title">
          {{ s.tab ? s.tab.title || s.tab.url : `Window (${s.window?.tabs?.length ?? 0} tabs)` }}
        </span>
        <span class="reopen-pill">Reopen</span>
      </div>
    </template>

    <div class="section-label">
      <span>{{ query.trim() ? 'Matching history' : 'Browsing history' }}</span>
      <span class="section-rule" aria-hidden="true" />
      <span v-if="historyItems.length" class="section-count">{{ historyItems.length }}</span>
    </div>
    <div v-if="historyItems.length === 0" class="empty">
      <div class="empty-well">
        {{ query.trim() ? `No history matches “${query.trim()}”.` : 'No recent history entries.' }}
      </div>
    </div>
    <div
      v-for="(item, idx) in historyItems"
      :key="item.id"
      :data-row-idx="idx"
      role="option"
      :aria-selected="activeIndex === idx"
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
      <span class="time">{{ formatClockTime(item.lastVisitTime) }}</span>
      <kbd v-if="activeIndex === idx" class="action-kbd" aria-hidden="true">Open ↵</kbd>
    </div>
  </div>
</template>

<style scoped>
.list-view {
  flex: 1;
  overflow-y: auto;
  padding: 5px 0 16px;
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

.row.search-focus {
  border-color: var(--accent);
  box-shadow: var(--raise-shadow);
  background: color-mix(in srgb, var(--bg-active) 72%, var(--surface));
}

.fav {
  width: var(--icon-size);
  height: var(--icon-size);
  border-radius: 3.5px;
  flex-shrink: 0;
}

.win-icon {
  width: var(--icon-size);
  height: var(--icon-size);
  color: var(--accent);
  flex-shrink: 0;
}

.title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Always-discoverable tactile Reopen affordance */
.reopen-pill {
  font-size: 10.5px;
  font-weight: 600;
  padding: 1.5px 8px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--surface);
  box-shadow: var(--raise-shadow);
  color: var(--text-muted);
  flex-shrink: 0;
  transition: border-color 0.1s ease, color 0.1s ease, background-color 0.1s ease;
}

.closed-row:hover .reopen-pill {
  border-color: color-mix(in srgb, var(--accent) 55%, var(--border-strong));
  background: var(--accent-soft);
  color: var(--accent);
}

.host {
  font-size: 11px;
  color: var(--text-muted);
  max-width: 105px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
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
