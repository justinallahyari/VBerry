<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { DEFAULT_SETTINGS, type Settings, type ThemeId } from '@/shared/types'
import { isVivaldi, openShortcutsPage } from '@/shared/env'
import { loadSettings, normalizeSettings, saveSettings, STORAGE_KEYS } from '@/shared/storage'
import { applyVisualTheme, getEffectivePresetPalette } from '@/shared/themes'

const commands = ref<chrome.commands.Command[]>([])
const settings = ref<Settings>({ ...DEFAULT_SETTINGS })
const vivaldiDetected = ref(false)
const showMoreShortcuts = ref(false)
const savedNotice = ref('')
const activeStep = ref('step-keys')

const STEP_IDS = ['step-keys', 'step-style', 'step-browser', 'step-vivaldi'] as const

const QUICK_THEMES = computed(() => {
  const browserThemeId: ThemeId = vivaldiDetected.value ? 'vivaldi' : 'chrome'
  const browserLabel = vivaldiDetected.value ? 'Vivaldi Match' : 'Chrome Match'
  return [
    {
      id: 'auto' as ThemeId,
      name: 'System Auto',
      desc: 'Ceramic Lab & Anodized Slate',
      split: true,
      light: getEffectivePresetPalette('light'),
      dark: getEffectivePresetPalette('dark'),
    },
    {
      id: browserThemeId,
      name: browserLabel,
      desc: 'Matches browser chrome',
      split: true,
      light: getEffectivePresetPalette(vivaldiDetected.value ? 'vivaldi-light' : 'chrome-light'),
      dark: getEffectivePresetPalette(vivaldiDetected.value ? 'vivaldi-dark' : 'chrome-dark'),
    },
    {
      id: 'light' as ThemeId,
      name: 'Ceramic Lab',
      desc: 'Daylight aluminum & cobalt',
      split: false,
      palette: getEffectivePresetPalette('light'),
    },
    {
      id: 'dark' as ThemeId,
      name: 'Anodized Slate',
      desc: 'Deep graphite & sky cobalt',
      split: false,
      palette: getEffectivePresetPalette('dark'),
    },
    {
      id: 'paper' as ThemeId,
      name: 'Warm Paper',
      desc: 'Cotton & persimmon',
      split: false,
      palette: getEffectivePresetPalette('paper'),
    },
    {
      id: 'pine' as ThemeId,
      name: 'Evergreen Studio',
      desc: 'Spruce dark & sage',
      split: false,
      palette: getEffectivePresetPalette('pine'),
    },
  ]
})

function flashNotice(msg: string) {
  savedNotice.value = msg
  setTimeout(() => {
    if (savedNotice.value === msg) savedNotice.value = ''
  }, 2000)
}

async function applyQuickSetting<K extends keyof Settings>(key: K, value: Settings[K], msg: string) {
  settings.value = { ...settings.value, [key]: value }
  applyVisualTheme(settings.value)
  await saveSettings({ [key]: value })
  flashNotice(msg)
}

interface CommandCard {
  name: string
  title: string
  note: string
  shortcut: string
}

const ESSENTIAL_COMMANDS = [
  {
    name: '_execute_action',
    title: 'Open Quick Search',
    note: 'Jump to any open tab, saved bookmark, or visited page from anywhere.',
  },
  {
    name: 'toggle_side_panel',
    title: 'Toggle side panel',
    note: 'Show or hide your vertical tab tree without leaving the keyboard.',
  },
] as const

const OPTIONAL_COMMANDS = [
  {
    name: 'new_tab_in_panel',
    title: 'New tab in active group',
    note: 'Open a fresh tab directly inside the group you are viewing.',
  },
  {
    name: 'create_snapshot',
    title: 'Save tab snapshot',
    note: 'Capture open windows, groups, and nested branches in one keystroke.',
  },
  {
    name: 'discard_inactive_tabs',
    title: 'Unload inactive tabs',
    note: 'Put background tabs to sleep to free memory while keeping your tree intact.',
  },
] as const

function buildCommandCards(
  defs: ReadonlyArray<{ name: string; title: string; note: string }>
): CommandCard[] {
  const byName = new Map(commands.value.map(c => [c.name ?? '', c]))
  return defs.map(def => ({
    ...def,
    shortcut: byName.get(def.name)?.shortcut || '',
  }))
}

const essentialCards = computed(() => buildCommandCards(ESSENTIAL_COMMANDS))
const optionalCards = computed(() => buildCommandCards(OPTIONAL_COMMANDS))

async function loadCommands() {
  try {
    commands.value = await chrome.commands.getAll()
  } catch {
    commands.value = []
  }
}

function openSettings(hash = '') {
  const base = chrome.runtime.getURL('options.html')
  if (hash) {
    void chrome.tabs.create({ url: `${base}${hash}`, active: true }).catch(() => {})
    return
  }
  void chrome.runtime.openOptionsPage()
}

function scrollToStep(id: string) {
  activeStep.value = id
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function onScrollSpy() {
  const threshold = 140
  for (let i = STEP_IDS.length - 1; i >= 0; i--) {
    const el = document.getElementById(STEP_IDS[i])
    if (el && el.getBoundingClientRect().top <= threshold) {
      activeStep.value = STEP_IDS[i]
      return
    }
  }
  activeStep.value = STEP_IDS[0]
}

function onStorageChanged(changes: Record<string, chrome.storage.StorageChange>, area: string) {
  if (area === 'local' && changes[STORAGE_KEYS.settings]) {
    settings.value = normalizeSettings(changes[STORAGE_KEYS.settings].newValue)
    applyVisualTheme(settings.value)
  }
}

onMounted(async () => {
  const [loaded, viv] = await Promise.all([loadSettings(), isVivaldi(), loadCommands()])
  settings.value = loaded
  vivaldiDetected.value = viv
  applyVisualTheme(loaded)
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
  <div class="welcome-shell">
    <!-- Sticky Header -->
    <header class="journey-bar">
      <div class="journey-inner">
        <div class="brand-lockup">
          <img class="logo" src="/icons/icon-128.png" alt="VBerry" />
          <div>
            <div class="brand-name">VBerry</div>
            <div class="brand-sub">Setup Guide</div>
          </div>
        </div>

        <nav class="step-nav" aria-label="Setup steps">
          <button
            type="button"
            class="step-pill"
            :class="{ active: activeStep === 'step-keys' }"
            :aria-current="activeStep === 'step-keys' ? 'step' : undefined"
            @click="scrollToStep('step-keys')"
          >
            <span class="step-num">1</span>
            <span>Shortcuts</span>
          </button>
          <button
            type="button"
            class="step-pill"
            :class="{ active: activeStep === 'step-style' }"
            :aria-current="activeStep === 'step-style' ? 'step' : undefined"
            @click="scrollToStep('step-style')"
          >
            <span class="step-num">2</span>
            <span>Style</span>
          </button>
          <button
            type="button"
            class="step-pill"
            :class="{ active: activeStep === 'step-browser' }"
            :aria-current="activeStep === 'step-browser' ? 'step' : undefined"
            @click="scrollToStep('step-browser')"
          >
            <span class="step-num">3</span>
            <span>Browser</span>
          </button>
          <span class="step-sep" aria-hidden="true" />
          <button
            type="button"
            class="step-pill"
            :class="{ active: activeStep === 'step-vivaldi' }"
            :aria-current="activeStep === 'step-vivaldi' ? 'step' : undefined"
            @click="scrollToStep('step-vivaldi')"
          >
            <span>For Vivaldi</span>
          </button>
        </nav>

        <div class="journey-right">
          <button type="button" class="btn-secondary small" @click="openSettings()">
            Preferences
          </button>
        </div>
      </div>
    </header>

    <main class="welcome-page">
      <!-- Step 1: Welcome & Keyboard Shortcuts -->
      <section id="step-keys" class="hero-card">
        <div class="hero-top">
          <div class="hero-copy">
            <h1>Vertical tab trees with fast keyboard control.</h1>
            <p class="hero-lead">
              Organize open tabs into nested branches and workspaces, jump anywhere with Quick
              Search, and bind keys below — your assignments refresh automatically when you return.
            </p>
          </div>
          <div class="hero-actions">
            <button type="button" class="btn-primary" @click="openShortcutsPage">
              Configure shortcuts
            </button>
            <button type="button" class="btn-secondary" @click="openSettings('#import')">
              Import from Sidebery
            </button>
          </div>
        </div>

        <div class="keys-panel">
          <div v-for="card in essentialCards" :key="card.name" class="key-row">
            <div>
              <div class="key-title">{{ card.title }}</div>
              <div class="key-note">{{ card.note }}</div>
            </div>
            <kbd class="kbd" :class="{ unset: !card.shortcut }">
              {{ card.shortcut || 'Unassigned' }}
            </kbd>
          </div>

          <div class="more-keys-wrap">
            <button
              type="button"
              class="more-keys-btn"
              :aria-expanded="showMoreShortcuts"
              @click="showMoreShortcuts = !showMoreShortcuts"
            >
              <span>{{
                showMoreShortcuts ? 'Hide optional shortcuts' : 'Show 3 optional power shortcuts'
              }}</span>
              <svg
                class="more-keys-chev"
                :class="{ open: showMoreShortcuts }"
                viewBox="0 0 16 16"
                aria-hidden="true"
              >
                <path
                  d="m4 6 4 4 4-4"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            </button>

            <div v-if="showMoreShortcuts" class="optional-keys">
              <div v-for="card in optionalCards" :key="card.name" class="key-row">
                <div>
                  <div class="key-title">{{ card.title }}</div>
                  <div class="key-note">{{ card.note }}</div>
                </div>
                <kbd class="kbd" :class="{ unset: !card.shortcut }">
                  {{ card.shortcut || 'Unassigned' }}
                </kbd>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- Step 2: Live Quick Personalization -->
      <section id="step-style" class="step-section">
        <div class="section-head">
          <div>
            <h2>Dial in your look and density</h2>
            <p class="hint">
              Changes apply live across VBerry and save automatically — you can fine-tune every
              color and size later in Preferences.
            </p>
          </div>
          <span v-if="savedNotice" class="toast-pill" role="status">{{ savedNotice }}</span>
        </div>

        <div class="theme-grid" role="radiogroup" aria-label="Quick theme">
          <button
            v-for="t in QUICK_THEMES"
            :key="t.id"
            type="button"
            role="radio"
            class="theme-card"
            :class="{ selected: settings.theme === t.id }"
            :aria-checked="settings.theme === t.id"
            @click="applyQuickSetting('theme', t.id, `${t.name} applied`)"
          >
            <div v-if="t.split && t.light && t.dark" class="swatch-split">
              <div class="swatch-half" :style="{ background: t.light.bg }">
                <span class="swatch-bar" :style="{ background: t.light.defaultAccent }" />
              </div>
              <div class="swatch-half" :style="{ background: t.dark.bg }">
                <span class="swatch-bar" :style="{ background: t.dark.defaultAccent }" />
              </div>
            </div>
            <div v-else-if="t.palette" class="swatch-single" :style="{ background: t.palette.bg }">
              <span
                class="swatch-surface"
                :style="{ background: t.palette.surface, borderColor: t.palette.border }"
              >
                <span class="swatch-bar" :style="{ background: t.palette.defaultAccent }" />
              </span>
            </div>
            <div class="theme-meta">
              <strong>{{ t.name }}</strong>
              <span>{{ t.desc }}</span>
            </div>
          </button>
        </div>

        <div class="prefs-strip">
          <div class="pref-card">
            <div>
              <strong>Row density</strong>
              <p>Comfortable gives breathing room; compact fits more tabs on screen.</p>
            </div>
            <div class="seg-group" role="radiogroup" aria-label="Row density">
              <button
                type="button"
                role="radio"
                class="seg-btn"
                :class="{ active: settings.density === 'comfortable' }"
                :aria-checked="settings.density === 'comfortable'"
                @click="applyQuickSetting('density', 'comfortable', 'Comfortable density')"
              >
                Comfortable
              </button>
              <button
                type="button"
                role="radio"
                class="seg-btn"
                :class="{ active: settings.density === 'compact' }"
                :aria-checked="settings.density === 'compact'"
                @click="applyQuickSetting('density', 'compact', 'Compact density')"
              >
                Compact
              </button>
            </div>
          </div>

          <label class="pref-card check-card">
            <div>
              <strong>Nest child tabs under their opener</strong>
              <p>Links you open automatically indent underneath the parent tab.</p>
            </div>
            <input
              type="checkbox"
              class="vb-switch"
              :checked="settings.autoNestChildTabs"
              @change="
                applyQuickSetting(
                  'autoNestChildTabs',
                  ($event.target as HTMLInputElement).checked,
                  'Tree behavior saved'
                )
              "
            />
          </label>
        </div>
      </section>

      <!-- Step 3: Browser Integration -->
      <section id="step-browser" class="step-section">
        <div class="section-head">
          <div>
            <h2>Pin VBerry where your hand expects it</h2>
            <p class="hint">
              Pin the VBerry icon to your toolbar for one-click Quick Search and instant Side Panel
              access.
            </p>
          </div>
        </div>

        <div class="info-card">
          <h3>Toolbar &amp; Side Panel</h3>
          <p>
            Click the browser’s <strong>Extensions puzzle icon</strong> and pin
            <strong>VBerry</strong>. Left-click the icon for Quick Search, or right-click it to open
            the vertical tab tree Side Panel.
          </p>
          <div class="card-actions">
            <button type="button" class="btn-secondary" @click="openSettings()">
              Open all preferences
            </button>
            <button type="button" class="btn-secondary" @click="openSettings('#sync')">
              Set up Account Sync
            </button>
          </div>
        </div>
      </section>

      <!-- For Vivaldi Users: Themes & CSS Hacks -->
      <section id="step-vivaldi" class="step-section">
        <div class="section-head">
          <div>
            <h2>Vivaldi themes &amp; CSS hacks</h2>
            <p class="hint">
              Pair VBerry with matching native Vivaldi themes and optional edge-to-edge UI mods from
              the
              <a
                class="extra-link"
                href="https://github.com/justinallahyari/VBerry"
                target="_blank"
                rel="noreferrer"
              >
                VBerry GitHub repository
              </a>.
            </p>
          </div>
          <button type="button" class="btn-secondary small" @click="openSettings('#sec-appearance')">
            Choose VBerry theme
          </button>
        </div>

        <div class="extras-grid">
          <div class="info-card">
            <div class="extra-head">
              <h3>Matching Vivaldi themes</h3>
              <a
                class="extra-link"
                href="https://github.com/justinallahyari/VBerry/tree/main/vivaldi%20themes"
                target="_blank"
                rel="noreferrer"
              >
                View <code>vivaldi themes/</code>
              </a>
            </div>
            <p>
              Includes 12 ready-to-import Vivaldi <code>.zip</code> themes matched 1:1 to every
              VBerry palette (Vivaldi Light/Dark, Chrome Light/Dark, and all 8 studio themes) with
              matching canvas, rail, text, accent, and corner rounding.
            </p>
            <ol class="extra-steps">
              <li>
                Open <strong>Vivaldi Settings → Themes</strong>
                (<code>vivaldi://settings/themes/</code>) and click <strong>Open Theme…</strong>.
              </li>
              <li>Import any <code>.zip</code> from <code>vivaldi themes/</code>.</li>
              <li>
                Pick the matching theme in
                <strong>VBerry Preferences → Appearance &amp; tabs</strong> (or tweak colors in the
                Theme Studio).
              </li>
            </ol>
          </div>

          <div class="info-card">
            <div class="extra-head">
              <h3>Optional Vivaldi CSS hacks</h3>
              <a
                class="extra-link"
                href="https://github.com/justinallahyari/VBerry/tree/main/vivaldi%20css%20hacks"
                target="_blank"
                rel="noreferrer"
              >
                View <code>vivaldi css hacks/</code>
              </a>
            </div>
            <p>
              Optional Vivaldi Custom UI CSS files for a cleaner, edge-to-edge sidebar. Enable
              <strong>Allow for using CSS modifications</strong> in
              <code>vivaldi://experiments</code>, pick the folder in
              <strong>Settings → Appearance → Custom UI Modifications</strong>, and restart Vivaldi:
            </p>
            <ul class="hack-list">
              <li>
                <code>hide-panel-switch.css</code> — Hides Vivaldi's vertical panel icon strip so
                VBerry fills the full panel width and collapses cleanly to 0px when closed.
              </li>
              <li>
                <code>hide-webpanel-header.css</code> — Hides the Web Panel title/navigation header
                bar so VBerry uses the full sidebar height.
              </li>
              <li>
                <code>hide-window-borders.css</code> — Removes outer right and bottom window
                borders, narrows the sidebar-to-page gap to 3px, and keeps fullscreen flush
                edge-to-edge.
              </li>
            </ul>
          </div>
        </div>
      </section>
    </main>
  </div>
</template>

<style scoped>
.welcome-shell {
  min-height: 100vh;
  background: var(--bg);
  color: var(--text);
}

/* Sticky Header Bar */
.journey-bar {
  position: sticky;
  top: 0;
  z-index: 30;
  background: color-mix(in srgb, var(--surface) 88%, transparent);
  backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--border);
}

.journey-inner {
  max-width: 1000px;
  margin: 0 auto;
  padding: 11px 24px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}

.brand-lockup {
  display: flex;
  align-items: center;
  gap: 11px;
}

.logo {
  width: 34px;
  height: 34px;
  border-radius: 7px;
  display: block;
}

.brand-name {
  font-family: var(--font-display);
  font-weight: 700;
  font-size: 16px;
  line-height: 1.1;
  letter-spacing: -0.02em;
}

.brand-sub {
  font-size: 11.5px;
  color: var(--text-muted);
}

.step-nav {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 3px;
  border-radius: 10px;
  background: var(--bg-subtle);
  border: 1px solid var(--border);
  box-shadow: var(--well-shadow);
}

.step-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--text-muted);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition:
    background-color var(--dur-instant) var(--ease-snap),
    color var(--dur-instant) var(--ease-snap),
    box-shadow var(--dur-instant) var(--ease-snap);
}

.step-pill:hover {
  background: color-mix(in srgb, var(--surface) 75%, transparent);
  border-color: var(--border);
  color: var(--text);
}

.step-pill.active {
  background: var(--surface);
  border-color: color-mix(in srgb, var(--accent) 42%, var(--border-strong));
  color: var(--accent);
  box-shadow: var(--raise-shadow);
}

.step-pill.active .step-num {
  background: var(--accent);
  border-color: transparent;
  color: var(--accent-text);
}

.step-sep {
  width: 1px;
  height: 16px;
  margin: 0 2px;
  background: var(--border);
}

.step-num {
  width: 17px;
  height: 17px;
  border-radius: 50%;
  background: var(--bg);
  border: 1px solid var(--border-strong);
  font-size: 10.5px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.journey-right {
  display: flex;
  align-items: center;
  gap: 10px;
}

/* Main Content */
.welcome-page {
  max-width: 1000px;
  margin: 0 auto;
  padding: 28px 24px 72px;
  display: flex;
  flex-direction: column;
  gap: 40px;
}

/* Step 1 Hero & Shortcuts Card */
.hero-card {
  scroll-margin-top: 84px;
  padding: 26px;
  border-radius: 16px;
  background: var(--surface);
  border: 1px solid var(--border);
  box-shadow: var(--shadow-md);
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.hero-top {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 20px;
  flex-wrap: wrap;
}

.hero-copy {
  display: flex;
  flex-direction: column;
  gap: 10px;
  flex: 1;
  min-width: 260px;
}

.hero-copy h1 {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(22px, 3vw, 28px);
  font-weight: 750;
  line-height: 1.15;
  letter-spacing: -0.025em;
  text-wrap: balance;
}

.hero-lead {
  margin: 0;
  font-size: 13.5px;
  color: var(--text-muted);
  line-height: 1.55;
  max-width: 64ch;
}

.hero-actions {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}

/* Step Sections */
.step-section {
  scroll-margin-top: 84px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.section-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}

.section-head h2 {
  margin: 0;
  font-family: var(--font-display);
  font-size: 20px;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.hint {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--text-muted);
  max-width: 62ch;
}

.toast-pill {
  padding: 5px 12px;
  border-radius: var(--r-pill);
  background: var(--success-soft);
  border: 1px solid color-mix(in srgb, var(--success) 40%, transparent);
  color: var(--success);
  font-size: 12px;
  font-weight: 600;
  animation: vb-pop-in var(--dur-fast) var(--ease-snap);
}

.theme-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.theme-card {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 10px;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: var(--surface);
  box-shadow: var(--raise-shadow);
  cursor: pointer;
  text-align: left;
  transition:
    border-color var(--dur-instant) var(--ease-snap),
    box-shadow var(--dur-instant) var(--ease-snap),
    transform var(--dur-instant) var(--ease-snap);
}

.theme-card:hover {
  border-color: var(--border-strong);
  box-shadow: var(--raise-shadow-hover);
  transform: translateY(-1.5px);
}

.theme-card.selected {
  padding: 9px;
  border: 2px solid var(--accent);
  box-shadow: var(--raise-shadow-hover);
}

.swatch-split,
.swatch-single {
  height: 44px;
  border-radius: 8px;
  border: 1px solid var(--border);
  overflow: hidden;
  display: flex;
}

.swatch-half {
  flex: 1;
  padding: 7px;
  display: flex;
  align-items: flex-end;
}

.swatch-single {
  padding: 6px;
}

.swatch-surface {
  flex: 1;
  border-radius: 5px;
  border: 1px solid transparent;
  padding: 6px;
  display: flex;
  align-items: center;
}

.swatch-bar {
  width: 26px;
  height: 5px;
  border-radius: var(--r-pill);
}

.theme-meta {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.theme-meta strong {
  font-size: 12.5px;
}

.theme-meta span {
  font-size: 11px;
  color: var(--text-muted);
}

.prefs-strip {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 12px;
}

.pref-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 14px 16px;
  border-radius: 12px;
  background: var(--surface);
  border: 1px solid var(--border);
  box-shadow: var(--raise-shadow);
}

.check-card {
  cursor: pointer;
}

.pref-card strong {
  display: block;
  font-size: 13px;
}

.pref-card p {
  margin: 2px 0 0;
  font-size: 12px;
  color: var(--text-muted);
}

.keys-panel {
  border-radius: 12px;
  background: var(--bg-subtle);
  border: 1px solid var(--border);
  box-shadow: var(--well-shadow);
  padding: 4px 16px;
}

.key-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 0;
  border-top: 1px solid var(--border);
}

.key-row:first-child {
  border-top: none;
}

.key-title {
  font-size: 13.5px;
  font-weight: 600;
}

.key-note {
  font-size: 12px;
  color: var(--text-muted);
  margin-top: 2px;
}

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
  background: var(--bg);
  box-shadow: var(--well-shadow);
  font-weight: 500;
}

.more-keys-wrap {
  border-top: 1px solid var(--border);
  padding: 8px 0 6px;
}

.more-keys-btn {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 6px 4px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--accent);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}

.more-keys-chev {
  width: 15px;
  height: 15px;
  flex-shrink: 0;
  transition: transform var(--dur-fast) var(--ease-snap);
}

.more-keys-chev.open {
  transform: rotate(180deg);
}

.optional-keys {
  animation: vb-slide-down var(--dur-fast) var(--ease-out);
}

.info-card {
  padding: 18px 20px;
  border-radius: 13px;
  background: var(--surface);
  border: 1px solid var(--border);
  box-shadow: var(--raise-shadow);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.info-card h3 {
  margin: 0;
  font-family: var(--font-display);
  font-size: 15px;
}

.info-card p {
  margin: 0;
  font-size: 12.5px;
  color: var(--text-muted);
  line-height: 1.55;
}

.card-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  padding-top: 4px;
}

.extras-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
  gap: 14px;
}

.extra-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.extra-link {
  color: var(--accent);
  font-size: 12px;
  font-weight: 600;
  text-decoration: none;
}

.extra-link:hover {
  text-decoration: underline;
}

.extra-steps,
.hack-list {
  margin: 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12.5px;
  color: var(--text-muted);
  line-height: 1.5;
}

.info-card code,
.extra-link code {
  padding: 1px 5px;
  border-radius: 5px;
  background: var(--bg-subtle);
  border: 1px solid var(--border);
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text);
}

/* Shared Tactile Buttons & Segmented Rockers */
.seg-group {
  display: inline-flex;
  padding: 2.5px;
  border-radius: 8px;
  background: var(--bg-subtle);
  border: 1px solid var(--border);
  box-shadow: var(--well-shadow);
  gap: 2px;
}

.seg-btn {
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-muted);
  padding: 4px 10px;
  border-radius: 6px;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
  transition:
    background-color var(--dur-instant) var(--ease-snap),
    color var(--dur-instant) var(--ease-snap),
    box-shadow var(--dur-instant) var(--ease-snap);
}

.seg-btn.active {
  background: var(--surface);
  border-color: var(--border-strong);
  color: var(--text);
  box-shadow: var(--raise-shadow);
}

.btn-primary,
.btn-secondary {
  padding: 8px 15px;
  border-radius: 8px;
  border: 1px solid var(--border-strong);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition:
    background-color var(--dur-instant) var(--ease-snap),
    box-shadow var(--dur-instant) var(--ease-snap),
    transform var(--dur-instant) var(--ease-snap);
}

.btn-primary.small,
.btn-secondary.small {
  padding: 6px 12px;
  font-size: 12px;
}

.btn-primary {
  background: var(--accent);
  color: var(--accent-text);
  border-color: transparent;
  box-shadow: var(--accent-key-shadow);
}

.btn-primary:hover {
  background: var(--accent-hover);
}

.btn-primary:active {
  transform: translateY(1px);
  box-shadow: var(--press-shadow);
}

.btn-secondary {
  background: var(--surface);
  color: var(--text);
  box-shadow: var(--raise-shadow);
}

.btn-secondary:hover {
  background: var(--bg-hover);
  box-shadow: var(--raise-shadow-hover);
}

.btn-secondary:active {
  transform: translateY(1px);
  box-shadow: var(--press-shadow);
}

.step-pill:focus-visible,
.theme-card:focus-visible,
.seg-btn:focus-visible,
.btn-primary:focus-visible,
.btn-secondary:focus-visible,
.more-keys-btn:focus-visible,
.extra-link:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

@media (max-width: 760px) {
  .hero-card {
    padding: 20px;
  }

  .step-nav {
    display: none;
  }

  .theme-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 440px) {
  .theme-grid {
    grid-template-columns: 1fr;
  }
}
</style>
