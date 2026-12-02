<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import {
  DEFAULT_SETTINGS,
  DEFAULT_SYNC_CONFIG,
  type SavedPanel,
  type Settings,
  type SyncConfig,
  type SyncStateMeta,
} from '@/shared/types'
import { applyVisualTheme } from '@/shared/themes'
import {
  loadSavedPanels,
  loadSettings,
  loadSnapshots,
  loadSyncConfig,
  loadSyncMeta,
  normalizeSettings,
  normalizeSyncConfig,
  normalizeSyncMeta,
  saveSettings,
  saveSnapshots,
  saveSyncConfig,
  STORAGE_KEYS,
  toArray,
} from '@/shared/storage'
import { reconcileSync } from '@/shared/sync'
import { isVivaldi, openShortcutsPage } from '@/shared/env'
import LayoutSection from './components/LayoutSection.vue'
import AppearanceSection from './components/AppearanceSection.vue'
import GroupsSection from './components/GroupsSection.vue'
import SyncSection from './components/SyncSection.vue'
import BackupSection from './components/BackupSection.vue'

const settings = ref<Settings>({ ...DEFAULT_SETTINGS })
const savedPanels = ref<SavedPanel[]>([])
const syncConfig = ref<SyncConfig>({ ...DEFAULT_SYNC_CONFIG })
const syncMeta = ref<SyncStateMeta>(normalizeSyncMeta(undefined))
const syncingNow = ref(false)
const commands = ref<chrome.commands.Command[]>([])
const vivaldiDetected = ref(false)
const statusMsg = ref('')
const activeSection = ref('sec-shortcuts')

const SECTIONS = [
  { id: 'sec-shortcuts', label: 'Shortcuts' },
  { id: 'sec-search', label: 'Quick Search' },
  { id: 'sec-layout', label: 'Layout' },
  { id: 'sec-appearance', label: 'Appearance & tabs' },
  { id: 'sec-groups', label: 'Groups & rules' },
  { id: 'sec-snapshots', label: 'Snapshots' },
  { id: 'sec-sync', label: 'Account sync' },
  { id: 'sec-backup', label: 'Backup & CSS' },
] as const

const HISTORY_RANGE_OPTIONS: Array<{ days: number; label: string }> = [
  { days: 1, label: 'Past 24 hours' },
  { days: 3, label: 'Past 3 days' },
  { days: 7, label: 'Past 7 days' },
  { days: 30, label: 'Past month' },
  { days: 90, label: 'Past 3 months' },
  { days: 365, label: 'Past year' },
  { days: 0, label: 'All time' },
]

const COMMAND_ORDER = [
  '_execute_action',
  'toggle_side_panel',
  'new_tab_in_panel',
  'create_snapshot',
  'discard_inactive_tabs',
]

const COMMAND_LABELS: Record<string, string> = {
  _execute_action: 'Open Quick Search',
  toggle_side_panel: 'Toggle side panel',
  new_tab_in_panel: 'New tab in active group',
  create_snapshot: 'Save tab snapshot',
  discard_inactive_tabs: 'Unload inactive tabs',
}

const UNIFIED_SEARCH_CHIPS: ReadonlyArray<{
  title: string
  items: ReadonlyArray<{
    key:
      | 'unifiedSearchTabs'
      | 'unifiedSearchBookmarks'
      | 'unifiedSearchHistory'
      | 'unifiedEmptyShowTabs'
      | 'unifiedEmptyShowBookmarks'
      | 'unifiedEmptyShowHistory'
    label: string
  }>
}> = [
  {
    title: 'Include when searching',
    items: [
      { key: 'unifiedSearchTabs', label: 'Open tabs' },
      { key: 'unifiedSearchBookmarks', label: 'Bookmarks' },
      { key: 'unifiedSearchHistory', label: 'History' },
    ],
  },
  {
    title: 'Show before typing',
    items: [
      { key: 'unifiedEmptyShowTabs', label: 'Recent tabs' },
      { key: 'unifiedEmptyShowBookmarks', label: 'Saved bookmarks' },
      { key: 'unifiedEmptyShowHistory', label: 'Recent history' },
    ],
  },
]

const SEARCH_TOGGLES: ReadonlyArray<{
  key:
    | 'autoHighlightSearchMatch'
    | 'searchAllGroups'
    | 'focusSearchOnPanelSwitch'
    | 'clearSearchOnSelect'
    | 'clearSearchOnPanelSwitch'
  label: string
  desc: string
}> = [
  {
    key: 'autoHighlightSearchMatch',
    label: 'Highlight top match while typing',
    desc: 'Press Enter immediately to jump to the best match.',
  },
  {
    key: 'searchAllGroups',
    label: 'Search tabs across all groups',
    desc: 'Turn off to filter only the group currently open.',
  },
  {
    key: 'focusSearchOnPanelSwitch',
    label: 'Keep search focused when switching popup views',
    desc: 'Leave the cursor in the search box when clicking group tabs.',
  },
  {
    key: 'clearSearchOnSelect',
    label: 'Clear search after opening a result',
    desc: 'Reset the search query once you jump to a match.',
  },
  {
    key: 'clearSearchOnPanelSwitch',
    label: 'Clear search when switching views',
    desc: 'Turn off to keep your query as you move between Tabs, Bookmarks, and History.',
  },
]

const HASH_TO_SECTION: Record<string, string> = {
  '#import': 'sec-backup',
  '#sync': 'sec-sync',
}

function scrollToSection(id: string) {
  activeSection.value = id
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

async function loadCommands() {
  try {
    const all = await chrome.commands.getAll()
    commands.value = [...all].sort((a, b) => {
      const ai = COMMAND_ORDER.indexOf(a.name ?? '')
      const bi = COMMAND_ORDER.indexOf(b.name ?? '')
      return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi)
    })
  } catch {
    commands.value = []
  }
}

function openWelcomeGuide() {
  void chrome.tabs
    .create({ url: chrome.runtime.getURL('welcome.html'), active: true })
    .catch(() => {})
}

function commandLabel(cmd: chrome.commands.Command): string {
  if (cmd.name && COMMAND_LABELS[cmd.name]) return COMMAND_LABELS[cmd.name]
  return cmd.description || cmd.name || ''
}

function flashStatus(msg: string) {
  statusMsg.value = msg
  setTimeout(() => {
    if (statusMsg.value === msg) statusMsg.value = ''
  }, 2000)
}

async function runSyncNow(silent = false) {
  if (syncingNow.value) return
  syncingNow.value = true
  try {
    let nextMeta: SyncStateMeta | undefined
    try {
      const res = await chrome.runtime.sendMessage<{
        ok?: boolean
        error?: string
        meta?: SyncStateMeta
      }>({ type: 'vberry:sync-now' })
      if (res?.meta) nextMeta = normalizeSyncMeta(res.meta)
    } catch {
      // Fall back to in-page reconcile if background worker is restarting
    }
    if (!nextMeta) {
      nextMeta = await reconcileSync()
    }
    syncMeta.value = nextMeta
    if (!silent) {
      flashStatus(nextMeta.lastError ? 'Sync issue' : 'Synced')
    }
  } finally {
    syncingNow.value = false
  }
}

async function updateSyncToggle(key: keyof SyncConfig, value: boolean) {
  syncConfig.value[key] = value
  await saveSyncConfig({ [key]: value })
  if (syncConfig.value.enabled && (key === 'enabled' || value === true)) {
    await runSyncNow(true)
  }
  flashStatus(syncConfig.value.enabled ? 'Sync updated' : 'Sync paused')
}

async function load() {
  const [s, p, sc, sm, viv] = await Promise.all([
    loadSettings(),
    loadSavedPanels(),
    loadSyncConfig(),
    loadSyncMeta(),
    isVivaldi(),
    loadCommands(),
  ])
  settings.value = s
  savedPanels.value = p
  syncConfig.value = sc
  syncMeta.value = sm
  vivaldiDetected.value = viv
  applyVisualTheme(s)
  const targetSection =
    HASH_TO_SECTION[location.hash] ??
    (location.hash.startsWith('#sec-') && SECTIONS.some(sec => sec.id === location.hash.slice(1))
      ? location.hash.slice(1)
      : null)
  if (targetSection) {
    activeSection.value = targetSection
    setTimeout(() => scrollToSection(targetSection), 60)
  }
  if (sc.enabled && sm.lastSyncedAt === null) {
    void runSyncNow(true)
  }
}

function patchLocalSettings(patch: Partial<Settings>) {
  settings.value = { ...settings.value, ...patch }
}

async function updateSettingsBatch(patch: Partial<Settings>) {
  settings.value = { ...settings.value, ...patch }
  await saveSettings(patch)
  applyVisualTheme(settings.value)
  flashStatus('Saved')
}

async function updateSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
  await updateSettingsBatch({ [key]: value })
  if (key === 'maxSnapshots' && typeof value === 'number' && value > 0) {
    const snaps = await loadSnapshots()
    if (snaps.length > value) {
      await saveSnapshots(snaps.slice(0, value))
    }
  }
  if (key === 'browserMode') {
    vivaldiDetected.value = await isVivaldi()
  }
}

function onScrollSpy() {
  const threshold = 130
  for (let i = SECTIONS.length - 1; i >= 0; i--) {
    const el = document.getElementById(SECTIONS[i].id)
    if (el && el.getBoundingClientRect().top <= threshold) {
      activeSection.value = SECTIONS[i].id
      return
    }
  }
}

function onStorageChanged(changes: Record<string, chrome.storage.StorageChange>, area: string) {
  if (area !== 'local') return
  if (changes[STORAGE_KEYS.settings]) {
    settings.value = normalizeSettings(changes[STORAGE_KEYS.settings].newValue)
    applyVisualTheme(settings.value)
  }
  if (changes[STORAGE_KEYS.savedPanels]) {
    savedPanels.value = toArray<SavedPanel>(changes[STORAGE_KEYS.savedPanels].newValue)
  }
  if (changes[STORAGE_KEYS.syncConfig]) {
    syncConfig.value = normalizeSyncConfig(changes[STORAGE_KEYS.syncConfig].newValue)
  }
  if (changes[STORAGE_KEYS.syncMeta]) {
    syncMeta.value = normalizeSyncMeta(changes[STORAGE_KEYS.syncMeta].newValue)
  }
}

onMounted(() => {
  void load()
  window.addEventListener('focus', loadCommands)
  window.addEventListener('scroll', onScrollSpy, { passive: true })
  chrome.storage?.onChanged?.addListener(onStorageChanged)
})

onUnmounted(() => {
  window.removeEventListener('focus', loadCommands)
  window.removeEventListener('scroll', onScrollSpy)
  chrome.storage?.onChanged?.removeListener(onStorageChanged)
})
</script>

<template>
  <div class="studio">
    <!-- Sticky Tactile Control Rail -->
    <aside class="rail">
      <div class="rail-inner">
        <div class="rail-head">
          <div class="brand">
            <div class="logo-bezel">
              <img class="logo" src="/icons/icon-128.png" alt="VBerry" />
            </div>
            <div>
              <div class="brand-name">VBerry</div>
              <div class="brand-sub">Preferences</div>
            </div>
          </div>

          <button type="button" class="guide-btn mobile-guide-btn" @click="openWelcomeGuide">
            Setup guide
          </button>
        </div>

        <nav class="rail-nav" aria-label="Settings sections">
          <button
            v-for="sec in SECTIONS"
            :key="sec.id"
            type="button"
            class="nav-item"
            :class="{ active: activeSection === sec.id }"
            :aria-current="activeSection === sec.id ? 'location' : undefined"
            @click="scrollToSection(sec.id)"
          >
            {{ sec.label }}
          </button>
        </nav>

        <div class="rail-foot">
          <button type="button" class="guide-btn desktop-guide-btn" @click="openWelcomeGuide">
            Setup guide
          </button>

          <div v-if="statusMsg" class="status-pill" role="status">
            <span class="status-dot" aria-hidden="true" />
            <span>{{ statusMsg }}</span>
          </div>
        </div>
      </div>
    </aside>

    <!-- Main Preferences Column -->
    <main class="content">
      <!-- Keyboard Shortcuts -->
      <section id="sec-shortcuts" class="section-block">
        <div class="section-head">
          <div>
            <h2>Keyboard shortcuts</h2>
            <p class="hint">
              Bind keys on your browser's extension shortcuts page. Assigned keys refresh
              automatically when you return here.
            </p>
          </div>
          <button type="button" class="btn-primary" @click="openShortcutsPage">
            Configure shortcuts
          </button>
        </div>

        <div class="surface-panel">
          <div v-for="cmd in commands" :key="cmd.name" class="setting-row">
            <div class="label">{{ commandLabel(cmd) }}</div>
            <kbd class="kbd" :class="{ unset: !cmd.shortcut }">
              {{ cmd.shortcut || 'Unassigned' }}
            </kbd>
          </div>
        </div>

        <p class="tip-line">
          <template v-if="vivaldiDetected">
            Left-click the VBerry toolbar button to open Quick Search, or press your side panel
            shortcut anytime to toggle the vertical tab tree.
          </template>
          <template v-else>
            Left-click the VBerry toolbar button for Quick Search, right-click it to open the side
            panel, or type <code>=</code> then Space in the address bar.
          </template>
        </p>
      </section>

      <!-- Quick Search -->
      <section id="sec-search" class="section-block">
        <div class="section-head">
          <div>
            <h2>Quick Search</h2>
            <p class="hint">Choose which view opens first and which sources are searched together.</p>
          </div>
        </div>

        <div class="surface-panel">
          <div class="setting-row">
            <div>
              <div class="label">Default popup view</div>
              <div class="desc">
                First view shown when you open the toolbar popup.
                <span
                  v-if="settings.popupDefaultView === 'search' && !settings.unifiedSearch"
                  class="warn-inline"
                >
                  Unified Search is turned off, so the popup will open to your active tab group.
                </span>
              </div>
            </div>
            <select
              :value="settings.popupDefaultView"
              @change="
                updateSetting(
                  'popupDefaultView',
                  ($event.target as HTMLSelectElement).value as Settings['popupDefaultView']
                )
              "
            >
              <option value="search">Unified Search</option>
              <option value="tabs">Tabs (active group)</option>
              <option value="bookmarks">Bookmarks</option>
              <option value="history">History</option>
              <option value="snapshots">Snapshots</option>
            </select>
          </div>

          <label class="setting-row check-row">
            <div>
              <div class="label">Unified Search</div>
              <div class="desc">
                Search open tabs, bookmarks, and recent history together in one ranked list.
              </div>
            </div>
            <input
              type="checkbox"
              class="vb-switch"
              :checked="settings.unifiedSearch"
              @change="updateSetting('unifiedSearch', ($event.target as HTMLInputElement).checked)"
            />
          </label>

          <template v-if="settings.unifiedSearch">
            <div class="nested-box">
              <div v-for="group in UNIFIED_SEARCH_CHIPS" :key="group.title" class="nested-row">
                <span class="nested-title">{{ group.title }}</span>
                <div class="chip-grid">
                  <label
                    v-for="chip in group.items"
                    :key="chip.key"
                    class="chip-toggle"
                    :class="{ on: settings[chip.key] }"
                  >
                    <input
                      type="checkbox"
                      :checked="settings[chip.key]"
                      @change="
                        updateSetting(chip.key, ($event.target as HTMLInputElement).checked)
                      "
                    />
                    <span>{{ chip.label }}</span>
                  </label>
                </div>
              </div>
            </div>
          </template>

          <label v-for="toggle in SEARCH_TOGGLES" :key="toggle.key" class="setting-row check-row">
            <div>
              <div class="label">{{ toggle.label }}</div>
              <div class="desc">{{ toggle.desc }}</div>
            </div>
            <input
              type="checkbox"
              class="vb-switch"
              :checked="settings[toggle.key]"
              @change="updateSetting(toggle.key, ($event.target as HTMLInputElement).checked)"
            />
          </label>

          <div class="setting-row">
            <div>
              <div class="label">History search window</div>
              <div class="desc">
                How far back to search in History and Unified Search.
                <span v-if="settings.historyDays === 0" class="warn-inline">
                  Searching all-time history may feel slower on multi-year profiles.
                </span>
              </div>
            </div>
            <select
              :value="settings.historyDays"
              @change="
                updateSetting('historyDays', Number(($event.target as HTMLSelectElement).value))
              "
            >
              <option v-for="opt in HISTORY_RANGE_OPTIONS" :key="opt.days" :value="opt.days">
                {{ opt.label }}
              </option>
            </select>
          </div>
        </div>
      </section>

      <LayoutSection
        :settings="settings"
        @update-setting="(k, v) => updateSetting(k, v as never)"
        @update-settings-batch="updateSettingsBatch"
      />

      <AppearanceSection
        :settings="settings"
        :vivaldi-detected="vivaldiDetected"
        @update-setting="(k, v) => updateSetting(k, v as never)"
        @patch-local-settings="patchLocalSettings"
        @status="flashStatus"
      />

      <GroupsSection
        :saved-panels="savedPanels"
        @update:saved-panels="p => (savedPanels = p)"
        @status="flashStatus"
      />

      <!-- Snapshots -->
      <section id="sec-snapshots" class="section-block">
        <div class="section-head">
          <div>
            <h2>Snapshots</h2>
            <p class="hint">
              Automatically back up open windows, groups, and nested tab hierarchies on a schedule.
            </p>
          </div>
        </div>

        <div class="surface-panel">
          <div class="setting-row">
            <div>
              <div class="label">Auto-save interval (minutes)</div>
              <div class="desc">Set to 0 to save snapshots manually only.</div>
            </div>
            <input
              type="number"
              min="0"
              step="15"
              class="num-input"
              :value="settings.autoSnapshotMinutes"
              @change="
                updateSetting(
                  'autoSnapshotMinutes',
                  Math.max(0, Number(($event.target as HTMLInputElement).value) || 0)
                )
              "
            />
          </div>

          <div class="setting-row">
            <div>
              <div class="label">Snapshots to keep</div>
              <div class="desc">Older snapshots roll off automatically past this limit.</div>
            </div>
            <input
              type="number"
              min="1"
              max="500"
              step="1"
              class="num-input"
              :value="settings.maxSnapshots"
              @change="
                updateSetting(
                  'maxSnapshots',
                  Math.max(
                    1,
                    Math.min(500, Math.round(Number(($event.target as HTMLInputElement).value) || 30))
                  )
                )
              "
            />
          </div>
        </div>
      </section>

      <SyncSection
        :sync-config="syncConfig"
        :sync-meta="syncMeta"
        :syncing-now="syncingNow"
        :vivaldi-detected="vivaldiDetected"
        @sync-now="runSyncNow"
        @update-toggle="updateSyncToggle"
      />

      <BackupSection
        :custom-css="settings.customCss"
        @update:custom-css="css => updateSetting('customCss', css)"
        @imported="load"
        @status="flashStatus"
      />
    </main>
  </div>
</template>

<style scoped>
.rail {
  min-width: 0;
  position: sticky;
  top: 28px;
}

.rail-inner {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.rail-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.guide-btn.mobile-guide-btn {
  display: none;
  width: auto;
  padding: 6px 12px;
  flex-shrink: 0;
  white-space: nowrap;
}

.brand {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 4px;
}

.logo-bezel {
  width: 42px;
  height: 42px;
  padding: 3px;
  border-radius: 11px;
  background: var(--surface);
  border: 1px solid var(--border);
  box-shadow: var(--raise-shadow);
  flex-shrink: 0;
}

.logo {
  width: 100%;
  height: 100%;
  border-radius: 8px;
  display: block;
}

.brand-name {
  font-family: var(--font-display);
  font-weight: 700;
  font-size: 18px;
  letter-spacing: -0.025em;
  line-height: 1.1;
}

.brand-sub {
  font-size: 12px;
  color: var(--text-muted);
  margin-top: 2px;
}

/* Recessed instrument navigation channel */
.rail-nav {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 5px;
  border-radius: 11px;
  background: var(--bg-subtle);
  border: 1px solid var(--border);
  box-shadow: var(--well-shadow);
}

.nav-item {
  position: relative;
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-muted);
  text-align: left;
  padding: 8px 12px;
  border-radius: 7.5px;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.1s ease, color 0.1s ease, box-shadow 0.1s ease,
    border-color 0.1s ease;
}

.nav-item:hover {
  color: var(--text);
  background: color-mix(in srgb, var(--surface) 55%, transparent);
}

.nav-item.active {
  background: var(--surface);
  color: var(--accent);
  font-weight: 600;
  border-color: color-mix(in srgb, var(--accent) 42%, var(--border-strong));
  box-shadow: var(--raise-shadow);
}

.nav-item:focus-visible,
.guide-btn:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.rail-foot {
  padding-top: 14px;
  border-top: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.guide-btn {
  width: 100%;
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  background: var(--surface);
  color: var(--text);
  box-shadow: var(--raise-shadow);
  font-size: 12px;
  font-weight: 600;
  padding: 8px 12px;
  text-align: center;
  cursor: pointer;
  transition:
    background-color var(--dur-instant) var(--ease-snap),
    transform var(--dur-instant) var(--ease-snap);
}

.guide-btn:hover {
  background: var(--bg-hover);
  box-shadow: var(--raise-shadow-hover);
}

.guide-btn:active {
  transform: translateY(1px);
  box-shadow: var(--press-shadow);
}

.status-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  align-self: flex-start;
  padding: 4px 11px;
  border-radius: 99px;
  border: 1px solid color-mix(in srgb, var(--accent) 40%, var(--border));
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 11.5px;
  font-weight: 600;
  animation: vb-pop-in var(--dur-fast) var(--ease-snap);
}

.status-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--accent);
}

/* Mechanical 3D Keycaps & Empty Key Sockets */
.kbd {
  padding: 4px 11px;
  border: 1px solid var(--border-strong);
  border-radius: 7px;
  background: var(--surface);
  box-shadow: var(--kbd-shadow);
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}

.kbd.unset {
  color: var(--text-muted);
  border-style: dashed;
  background: var(--bg-subtle);
  box-shadow: var(--well-shadow);
  font-weight: 500;
}

.nested-box {
  margin: 4px 0 10px;
  padding: 13px 15px;
  border: 1px solid var(--border);
  background: var(--bg-subtle);
  box-shadow: var(--well-shadow);
  border-radius: 10px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.nested-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.nested-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-muted);
}

.chip-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.chip-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 11px;
  border-radius: 7px;
  border: 1px solid var(--border);
  background: color-mix(in srgb, var(--surface) 60%, var(--bg));
  color: var(--text-muted);
  cursor: pointer;
  font-size: 12px;
  font-weight: 600;
  user-select: none;
  transition: border-color 0.1s ease, background-color 0.1s ease, color 0.1s ease,
    box-shadow 0.1s ease;
}

.chip-toggle input {
  margin: 0;
  accent-color: var(--accent);
}

.chip-toggle.on {
  border-color: color-mix(in srgb, var(--accent) 55%, var(--border-strong));
  background: var(--surface);
  color: var(--text);
  box-shadow: var(--raise-shadow);
}

.chip-toggle:focus-within {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

@media (max-width: 860px) {
  .rail {
    position: sticky;
    top: 0;
    z-index: 20;
    margin: 0 -16px;
    padding: 10px 16px;
    background: color-mix(in srgb, var(--bg) 92%, transparent);
    backdrop-filter: blur(10px);
    border-bottom: 1px solid var(--border);
  }

  .rail-inner {
    gap: 9px;
  }

  .guide-btn.mobile-guide-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .desktop-guide-btn {
    display: none;
  }

  .rail-nav {
    flex-direction: row;
    max-width: 100%;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .rail-nav::-webkit-scrollbar {
    display: none;
  }

  .nav-item {
    white-space: nowrap;
    flex-shrink: 0;
    padding: 6px 11px;
  }

  .rail-foot {
    padding-top: 0;
    border-top: none;
  }

  .rail-foot:not(:has(.status-pill)) {
    display: none;
  }
}
</style>
