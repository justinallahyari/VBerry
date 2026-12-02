<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import {
  DEFAULT_SETTINGS,
  type CustomTheme,
  type PresetThemeId,
  type Settings,
  type ThemeColors,
  type ThemeId,
} from '@/shared/types'
import {
  applyVisualTheme,
  AUTO_THEME_GROUPS,
  deriveThemePaletteFromColors,
  getEffectivePresetPalette,
  isAutoThemeId,
  normalizeHex,
  parseHexRgb,
  resolveEffectiveThemeId,
  resolveThemePalette,
  THEME_ORDER,
} from '@/shared/themes'
import { saveSettings, uid } from '@/shared/storage'

const props = defineProps<{
  settings: Settings
  vivaldiDetected: boolean
}>()

const emit = defineEmits<{
  updateSetting: [key: keyof Settings, value: Settings[keyof Settings]]
  patchLocalSettings: [patch: Partial<Settings>]
  status: [msg: string]
}>()

const previewFolded = ref(false)
const themeEditorOpen = ref(false)
const autoEditVariant = ref<'light' | 'dark'>('light')

const THEME_COLOR_FIELDS: ReadonlyArray<{ key: keyof Omit<ThemeColors, 'scheme'>; label: string }> = [
  { key: 'bg', label: 'Background' },
  { key: 'surface', label: 'Surface' },
  { key: 'bgSubtle', label: 'Toolbar strip' },
  { key: 'border', label: 'Border' },
  { key: 'text', label: 'Primary text' },
  { key: 'textMuted', label: 'Muted text' },
  { key: 'defaultAccent', label: 'Theme accent' },
]

const systemPrefersDark = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-color-scheme: dark)').matches

const hasCustomSizing = computed(
  () =>
    props.settings.fontSize !== DEFAULT_SETTINGS.fontSize ||
    props.settings.iconSize !== DEFAULT_SETTINGS.iconSize ||
    props.settings.uiIconSize !== DEFAULT_SETTINGS.uiIconSize ||
    props.settings.tabControlIconSize !== DEFAULT_SETTINGS.tabControlIconSize
)

const previewVars = computed(() => {
  const baseH = props.settings.density === 'compact' ? 26 : 32
  const padIcon = props.settings.density === 'compact' ? 8 : 12
  const padFont = props.settings.density === 'compact' ? 10 : 14
  const rowH = Math.max(
    baseH,
    props.settings.iconSize + padIcon,
    props.settings.fontSize + padFont
  )
  return {
    '--pv-font': `${props.settings.fontSize}px`,
    '--pv-icon': `${props.settings.iconSize}px`,
    '--pv-ui-icon': `${props.settings.uiIconSize}px`,
    '--pv-ctrl-icon': `${props.settings.tabControlIconSize}px`,
    '--pv-row-h': `${rowH}px`,
  }
})

const autoThemeCards = computed(() =>
  AUTO_THEME_GROUPS.map(g => {
    const lightP = getEffectivePresetPalette(g.lightId, props.settings.themeOverrides)
    const darkP = getEffectivePresetPalette(g.darkId, props.settings.themeOverrides)
    return {
      ...g,
      lightP,
      darkP,
      lightAccent: lightP.defaultAccent,
      darkAccent: darkP.defaultAccent,
    }
  })
)

const themeCards = computed(() =>
  THEME_ORDER.map(id => {
    const p = getEffectivePresetPalette(id, props.settings.themeOverrides)
    return { ...p, previewAccent: p.defaultAccent }
  })
)

const customThemeCards = computed(() =>
  (props.settings.customThemes ?? []).map(ct => {
    const p = deriveThemePaletteFromColors(
      {
        id: ct.id,
        name: ct.name || 'Custom theme',
        tagline: `Custom ${ct.scheme} theme`,
        isCustom: true,
      },
      ct
    )
    return { ...p, previewAccent: p.defaultAccent }
  })
)

const activePalette = computed(() => resolveThemePalette(props.settings, systemPrefersDark()))

const activeCustomTheme = computed<CustomTheme | null>(
  () => props.settings.customThemes.find(t => t.id === props.settings.theme) ?? null
)

const activeAutoGroup = computed(
  () => AUTO_THEME_GROUPS.find(g => g.id === props.settings.theme) ?? null
)

const editablePresetId = computed<PresetThemeId>(() => {
  if (activeAutoGroup.value) {
    return autoEditVariant.value === 'dark'
      ? activeAutoGroup.value.darkId
      : activeAutoGroup.value.lightId
  }
  return resolveEffectiveThemeId(props.settings.theme, systemPrefersDark())
})

const editablePalette = computed(() => {
  if (activeCustomTheme.value) {
    return deriveThemePaletteFromColors(
      {
        id: activeCustomTheme.value.id,
        name: activeCustomTheme.value.name || 'Custom theme',
        tagline: 'Custom theme',
        isCustom: true,
      },
      activeCustomTheme.value
    )
  }
  return getEffectivePresetPalette(editablePresetId.value, props.settings.themeOverrides)
})

let colorSaveTimer: ReturnType<typeof setTimeout> | undefined
function scheduleThemeSettingsSave(patch: Partial<Settings>, msg = 'Theme updated') {
  emit('patchLocalSettings', patch)
  applyVisualTheme({ ...props.settings, ...patch })
  clearTimeout(colorSaveTimer)
  colorSaveTimer = setTimeout(() => {
    void saveSettings(patch).then(() => emit('status', msg))
  }, 120)
}

function selectTheme(id: ThemeId) {
  if (isAutoThemeId(id)) {
    autoEditVariant.value = systemPrefersDark() ? 'dark' : 'light'
  }
  emit('updateSetting', 'theme', id)
}

function toggleThemeEditor() {
  if (!themeEditorOpen.value && isAutoThemeId(props.settings.theme)) {
    autoEditVariant.value = systemPrefersDark() ? 'dark' : 'light'
  }
  themeEditorOpen.value = !themeEditorOpen.value
}

async function createCustomThemeFromCurrent() {
  const src = editablePalette.value
  const index = props.settings.customThemes.length + 1
  const created: CustomTheme = {
    id: uid('theme'),
    name: activeCustomTheme.value ? `${src.name} copy` : `Custom theme ${index}`,
    scheme: src.scheme,
    bg: src.bg,
    surface: src.surface,
    bgSubtle: src.bgSubtle,
    border: src.border,
    text: src.text,
    textMuted: src.textMuted,
    defaultAccent: src.defaultAccent,
  }
  const patch: Partial<Settings> = {
    customThemes: [...props.settings.customThemes, created],
    theme: created.id,
  }
  emit('patchLocalSettings', patch)
  themeEditorOpen.value = true
  applyVisualTheme({ ...props.settings, ...patch })
  await saveSettings(patch)
  emit('status', 'Custom theme created')
}

async function deleteActiveCustomTheme() {
  const cur = activeCustomTheme.value
  if (!cur) return
  const fallbackTheme: ThemeId = props.vivaldiDetected ? 'vivaldi' : 'auto'
  const patch: Partial<Settings> = {
    customThemes: props.settings.customThemes.filter(t => t.id !== cur.id),
    theme: fallbackTheme,
  }
  emit('patchLocalSettings', patch)
  applyVisualTheme({ ...props.settings, ...patch })
  await saveSettings(patch)
  emit('status', 'Custom theme removed')
}

function updateCustomThemeName(name: string) {
  const cur = activeCustomTheme.value
  if (!cur) return
  const nextCustom = props.settings.customThemes.map(t =>
    t.id === cur.id ? { ...t, name: name.trim() || 'Custom theme' } : t
  )
  scheduleThemeSettingsSave({ customThemes: nextCustom })
}

function updateEditableThemeScheme(scheme: 'light' | 'dark') {
  if (activeCustomTheme.value) {
    const curId = activeCustomTheme.value.id
    const nextCustom = props.settings.customThemes.map(t =>
      t.id === curId ? { ...t, scheme } : t
    )
    scheduleThemeSettingsSave({ customThemes: nextCustom })
    return
  }
  const pid = editablePresetId.value
  const nextOverrides = {
    ...props.settings.themeOverrides,
    [pid]: { ...(props.settings.themeOverrides[pid] ?? {}), scheme },
  }
  scheduleThemeSettingsSave({ themeOverrides: nextOverrides })
}

function updateEditableThemeColor(key: keyof Omit<ThemeColors, 'scheme'>, rawValue: string) {
  const trimmed = rawValue.trim()
  if (!parseHexRgb(trimmed)) return
  const hex = normalizeHex(trimmed, editablePalette.value[key])

  if (activeCustomTheme.value) {
    const curId = activeCustomTheme.value.id
    const nextCustom = props.settings.customThemes.map(t =>
      t.id === curId ? { ...t, [key]: hex } : t
    )
    scheduleThemeSettingsSave({ customThemes: nextCustom })
    return
  }

  const pid = editablePresetId.value
  const nextOverrides = {
    ...props.settings.themeOverrides,
    [pid]: { ...(props.settings.themeOverrides[pid] ?? {}), [key]: hex },
  }
  scheduleThemeSettingsSave({ themeOverrides: nextOverrides })
}

async function resetPresetCustomization() {
  const pid = editablePresetId.value
  if (!props.settings.themeOverrides[pid]) return
  const nextOverrides = { ...props.settings.themeOverrides }
  delete nextOverrides[pid]
  const patch: Partial<Settings> = { themeOverrides: nextOverrides }
  emit('patchLocalSettings', patch)
  applyVisualTheme({ ...props.settings, ...patch })
  await saveSettings(patch)
  emit('status', 'Preset reset')
}

async function resetSizing() {
  const patch: Partial<Settings> = {
    fontSize: DEFAULT_SETTINGS.fontSize,
    iconSize: DEFAULT_SETTINGS.iconSize,
    uiIconSize: DEFAULT_SETTINGS.uiIconSize,
    tabControlIconSize: DEFAULT_SETTINGS.tabControlIconSize,
  }
  emit('patchLocalSettings', patch)
  await saveSettings(patch)
  emit('status', 'Sizes reset')
}

onUnmounted(() => {
  clearTimeout(colorSaveTimer)
})
</script>

<template>
  <section id="sec-appearance" class="section-block">
    <div class="section-head">
      <div>
        <h2>Appearance &amp; tabs</h2>
        <p class="hint">
          Tune theme, spacing, and icon proportions with instant visual feedback below.
        </p>
      </div>
      <button v-if="hasCustomSizing" type="button" class="btn-secondary" @click="resetSizing">
        Reset sizes
      </button>
    </div>

    <!-- Live Interactive Preview -->
    <div class="live-preview" :style="previewVars">
      <div class="pv-top">
        <div class="pv-pills">
          <span class="pv-pill" style="--pill-color: var(--accent)">
            <span>Tabs</span>
            <span v-if="settings.showTabCounts" class="pv-cnt">2</span>
          </span>
          <span class="pv-pill active" style="--pill-color: var(--grp-purple)">
            <span>Research</span>
            <span v-if="settings.showTabCounts" class="pv-cnt">3</span>
          </span>
          <span class="pv-pill" style="--pill-color: var(--grp-blue)">
            <span>Work</span>
            <span v-if="settings.showTabCounts" class="pv-cnt">5</span>
          </span>
        </div>
        <div class="pv-utils">
          <span class="pv-util">
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" stroke-width="1.5" />
              <path
                d="m10.5 10.5 3.2 3.2"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
              />
            </svg>
          </span>
          <span class="pv-util">
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path
                d="M4.2 2.2h7.6a1 1 0 0 1 1 1v10.6L8 11.1l-4.8 2.7V3.2a1 1 0 0 1 1-1Z"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linejoin="round"
              />
            </svg>
          </span>
        </div>
      </div>

      <div class="pv-tree">
        <div class="pv-row active" @click="previewFolded = !previewFolded">
          <span class="pv-fold" title="Click to test folding">
            <svg :class="{ folded: previewFolded }" viewBox="0 0 16 16" aria-hidden="true">
              <path
                d="M4 6l4 4 4-4"
                fill="none"
                stroke="currentColor"
                stroke-width="1.9"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </span>
          <span class="pv-title">Architecture RFC — Tab Tree Engine</span>
          <span v-if="previewFolded" class="pv-badge">+2</span>
          <span class="pv-close">
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path
                d="M4 4l8 8M12 4l-8 8"
                fill="none"
                stroke="currentColor"
                stroke-width="1.75"
                stroke-linecap="round"
              />
            </svg>
          </span>
        </div>

        <template v-if="!previewFolded">
          <div class="pv-row child">
            <span class="pv-guide" />
            <span class="pv-fav">
              <svg viewBox="0 0 16 16" aria-hidden="true">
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
            </span>
            <span class="pv-title">Vivaldi WebPanel lifecycle notes</span>
          </div>
          <div class="pv-row child">
            <span class="pv-guide" />
            <span class="pv-fav">
              <svg viewBox="0 0 16 16" aria-hidden="true">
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
            </span>
            <span class="pv-title">Sidebery backup schema reference</span>
          </div>
        </template>
      </div>
    </div>

    <div class="surface-panel">
      <div class="theme-block">
        <div class="theme-block-head">
          <div>
            <div class="label">Theme</div>
            <div class="desc">
              Choose Vivaldi or Chrome defaults, pick a studio palette, or customize and sync your
              own themes.
            </div>
          </div>
          <div class="theme-head-actions">
            <button type="button" class="btn-secondary" @click="toggleThemeEditor">
              {{ themeEditorOpen ? 'Done customizing' : 'Customize colors' }}
            </button>
            <button type="button" class="btn-primary" @click="createCustomThemeFromCurrent">
              New custom theme
            </button>
          </div>
        </div>

        <div class="theme-grid" role="radiogroup" aria-label="Theme">
          <button
            v-for="ag in autoThemeCards"
            :key="ag.id"
            type="button"
            class="theme-card"
            :class="{ selected: settings.theme === ag.id }"
            :title="ag.tagline"
            @click="selectTheme(ag.id)"
          >
            <div class="tc-preview tc-split">
              <div
                class="tc-half"
                :style="{ background: ag.lightP.bg, borderColor: ag.lightP.border }"
              >
                <span class="tc-bar" :style="{ background: ag.lightP.bgSubtle }" />
                <span
                  class="tc-row"
                  :style="{ background: ag.lightP.surface, borderLeftColor: ag.lightAccent }"
                />
              </div>
              <div
                class="tc-half"
                :style="{ background: ag.darkP.bg, borderColor: ag.darkP.border }"
              >
                <span class="tc-bar" :style="{ background: ag.darkP.bgSubtle }" />
                <span
                  class="tc-row"
                  :style="{ background: ag.darkP.surface, borderLeftColor: ag.darkAccent }"
                />
              </div>
            </div>
            <div class="tc-meta">
              <span class="tc-name">{{ ag.name }}</span>
              <span class="tc-tag">{{ ag.tag }}</span>
            </div>
          </button>

          <button
            v-for="tc in themeCards"
            :key="tc.id"
            type="button"
            class="theme-card"
            :class="{ selected: settings.theme === tc.id }"
            :title="tc.tagline"
            @click="selectTheme(tc.id)"
          >
            <div class="tc-preview" :style="{ background: tc.bg, borderColor: tc.border }">
              <div class="tc-top" :style="{ background: tc.bgSubtle, borderColor: tc.border }">
                <span class="tc-pill" :style="{ background: tc.surface }" />
                <span class="tc-dot" :style="{ background: tc.previewAccent }" />
              </div>
              <div class="tc-body">
                <div
                  class="tc-active-line"
                  :style="{ background: tc.surface, borderLeftColor: tc.previewAccent }"
                >
                  <span class="tc-ink" :style="{ background: tc.text }" />
                </div>
                <div class="tc-muted-line">
                  <span class="tc-ink muted" :style="{ background: tc.textMuted }" />
                </div>
              </div>
            </div>
            <div class="tc-meta">
              <span class="tc-name">{{ tc.name }}</span>
              <span class="tc-tag">
                {{ tc.scheme === 'dark' ? 'Dark' : 'Light' }}{{ tc.isModifiedPreset ? ' · Edited' : '' }}
              </span>
            </div>
          </button>

          <button
            v-for="ct in customThemeCards"
            :key="ct.id"
            type="button"
            class="theme-card"
            :class="{ selected: settings.theme === ct.id }"
            :title="ct.tagline"
            @click="selectTheme(ct.id)"
          >
            <div class="tc-preview" :style="{ background: ct.bg, borderColor: ct.border }">
              <div class="tc-top" :style="{ background: ct.bgSubtle, borderColor: ct.border }">
                <span class="tc-pill" :style="{ background: ct.surface }" />
                <span class="tc-dot" :style="{ background: ct.previewAccent }" />
              </div>
              <div class="tc-body">
                <div
                  class="tc-active-line"
                  :style="{ background: ct.surface, borderLeftColor: ct.previewAccent }"
                >
                  <span class="tc-ink" :style="{ background: ct.text }" />
                </div>
                <div class="tc-muted-line">
                  <span class="tc-ink muted" :style="{ background: ct.textMuted }" />
                </div>
              </div>
            </div>
            <div class="tc-meta">
              <span class="tc-name">{{ ct.name }}</span>
              <span class="tc-tag">Custom</span>
            </div>
          </button>
        </div>

        <!-- Interactive Theme Color Studio -->
        <div v-if="themeEditorOpen" class="theme-editor">
          <div class="theme-editor-head">
            <div class="theme-editor-title">
              <template v-if="activeCustomTheme">
                <input
                  type="text"
                  class="text-input theme-name-input"
                  aria-label="Custom theme name"
                  :value="activeCustomTheme.name"
                  placeholder="Theme name"
                  @change="updateCustomThemeName(($event.target as HTMLInputElement).value)"
                />
              </template>
              <template v-else>
                <span class="editor-heading">Customizing {{ editablePalette.name }}</span>
                <div
                  v-if="activeAutoGroup"
                  class="seg-group"
                  role="radiogroup"
                  aria-label="Variant to edit"
                >
                  <button
                    type="button"
                    class="seg-btn"
                    :class="{ active: autoEditVariant === 'light' }"
                    @click="autoEditVariant = 'light'"
                  >
                    Light variant
                  </button>
                  <button
                    type="button"
                    class="seg-btn"
                    :class="{ active: autoEditVariant === 'dark' }"
                    @click="autoEditVariant = 'dark'"
                  >
                    Dark variant
                  </button>
                </div>
              </template>
            </div>

            <div class="theme-editor-actions">
              <div class="seg-group" role="radiogroup" aria-label="Color scheme">
                <button
                  type="button"
                  class="seg-btn"
                  :class="{ active: editablePalette.scheme === 'light' }"
                  @click="updateEditableThemeScheme('light')"
                >
                  Light
                </button>
                <button
                  type="button"
                  class="seg-btn"
                  :class="{ active: editablePalette.scheme === 'dark' }"
                  @click="updateEditableThemeScheme('dark')"
                >
                  Dark
                </button>
              </div>

              <template v-if="activeCustomTheme">
                <button type="button" class="btn-secondary" @click="createCustomThemeFromCurrent">
                  Duplicate
                </button>
                <button type="button" class="btn-danger-ghost" @click="deleteActiveCustomTheme">
                  Delete
                </button>
              </template>
              <template v-else>
                <button type="button" class="btn-secondary" @click="createCustomThemeFromCurrent">
                  Save as new theme
                </button>
                <button
                  v-if="editablePalette.isModifiedPreset"
                  type="button"
                  class="btn-danger-ghost"
                  @click="resetPresetCustomization"
                >
                  Reset preset
                </button>
              </template>
            </div>
          </div>

          <div class="color-token-grid">
            <div v-for="field in THEME_COLOR_FIELDS" :key="field.key" class="token-cell">
              <label class="token-well" :title="`Pick ${field.label.toLowerCase()} color`">
                <input
                  type="color"
                  :value="editablePalette[field.key]"
                  @input="
                    updateEditableThemeColor(field.key, ($event.target as HTMLInputElement).value)
                  "
                />
                <span class="token-swatch" :style="{ background: editablePalette[field.key] }" />
              </label>
              <div class="token-meta">
                <span class="token-label">{{ field.label }}</span>
                <input
                  type="text"
                  class="token-hex-input"
                  maxlength="7"
                  :aria-label="`${field.label} hex code`"
                  :value="editablePalette[field.key].toUpperCase()"
                  @change="
                    updateEditableThemeColor(field.key, ($event.target as HTMLInputElement).value)
                  "
                />
              </div>
            </div>
          </div>
        </div>

        <div v-if="activePalette.vivaldiSlug" class="vivaldi-theme-note">
          Matching Vivaldi browser theme:
          <code>vivaldi themes/{{ activePalette.vivaldiSlug }}.zip</code>
          <span class="vivaldi-note-sub">(import in Vivaldi Settings → Themes → Open Theme)</span>
        </div>
      </div>

      <div class="setting-row">
        <div>
          <div class="label">Row density</div>
          <div class="desc">Compact fits more open tabs into a single screen height.</div>
        </div>
        <div class="seg-group" role="radiogroup" aria-label="Row density">
          <button
            type="button"
            class="seg-btn"
            :class="{ active: settings.density === 'comfortable' }"
            @click="emit('updateSetting', 'density', 'comfortable')"
          >
            Comfortable
          </button>
          <button
            type="button"
            class="seg-btn"
            :class="{ active: settings.density === 'compact' }"
            @click="emit('updateSetting', 'density', 'compact')"
          >
            Compact
          </button>
        </div>
      </div>

      <div class="setting-row">
        <div>
          <div class="label">Text size</div>
          <div class="desc">Font size in the side panel and Quick Search popup.</div>
        </div>
        <div class="range-wrap">
          <input
            type="range"
            min="10"
            max="20"
            step="1"
            :value="settings.fontSize"
            @input="
              emit('updateSetting', 'fontSize', Number(($event.target as HTMLInputElement).value))
            "
          />
          <span class="range-val">{{ settings.fontSize }}px</span>
        </div>
      </div>

      <div class="setting-row">
        <div>
          <div class="label">Site icon size</div>
          <div class="desc">Favicon size on regular and pinned tabs.</div>
        </div>
        <div class="range-wrap">
          <input
            type="range"
            min="12"
            max="28"
            step="1"
            :value="settings.iconSize"
            @input="
              emit('updateSetting', 'iconSize', Number(($event.target as HTMLInputElement).value))
            "
          />
          <span class="range-val">{{ settings.iconSize }}px</span>
        </div>
      </div>

      <div class="setting-row">
        <div>
          <div class="label">Toolbar icon size</div>
          <div class="desc">Navigation icons in the top utility strip.</div>
        </div>
        <div class="range-wrap">
          <input
            type="range"
            min="14"
            max="26"
            step="1"
            :value="settings.uiIconSize"
            @input="
              emit('updateSetting', 'uiIconSize', Number(($event.target as HTMLInputElement).value))
            "
          />
          <span class="range-val">{{ settings.uiIconSize }}px</span>
        </div>
      </div>

      <div class="setting-row">
        <div>
          <div class="label">Close &amp; fold icon size</div>
          <div class="desc">Close button and branch chevron size on each tab row.</div>
        </div>
        <div class="range-wrap">
          <input
            type="range"
            min="8"
            max="20"
            step="1"
            :value="settings.tabControlIconSize"
            @input="
              emit(
                'updateSetting',
                'tabControlIconSize',
                Number(($event.target as HTMLInputElement).value)
              )
            "
          />
          <span class="range-val">{{ settings.tabControlIconSize }}px</span>
        </div>
      </div>

      <label class="setting-row check-row">
        <div>
          <div class="label">Nest child tabs under their opener</div>
          <div class="desc">Links opened from a page automatically indent underneath it.</div>
        </div>
        <input
          type="checkbox"
          class="vb-switch"
          :checked="settings.autoNestChildTabs"
          @change="
            emit('updateSetting', 'autoNestChildTabs', ($event.target as HTMLInputElement).checked)
          "
        />
      </label>

      <label class="setting-row check-row">
        <div>
          <div class="label">Show tab counts on group pills</div>
          <div class="desc">Display the number of open tabs next to each group name.</div>
        </div>
        <input
          type="checkbox"
          class="vb-switch"
          :checked="settings.showTabCounts"
          @change="
            emit('updateSetting', 'showTabCounts', ($event.target as HTMLInputElement).checked)
          "
        />
      </label>

      <label class="setting-row check-row">
        <div>
          <div class="label">Collapse inactive groups in browser tab bar</div>
          <div class="desc">
            Automatically collapse native Chrome tab groups you aren't viewing.
          </div>
        </div>
        <input
          type="checkbox"
          class="vb-switch"
          :checked="settings.autoCollapseInactiveGroups"
          @change="
            emit(
              'updateSetting',
              'autoCollapseInactiveGroups',
              ($event.target as HTMLInputElement).checked
            )
          "
        />
      </label>

      <label class="setting-row check-row">
        <div>
          <div class="label">Confirm before closing all tabs in a group</div>
          <div class="desc">Ask before closing multiple tabs from a group menu.</div>
        </div>
        <input
          type="checkbox"
          class="vb-switch"
          :checked="settings.confirmCloseGroup"
          @change="
            emit('updateSetting', 'confirmCloseGroup', ($event.target as HTMLInputElement).checked)
          "
        />
      </label>

      <div class="setting-row">
        <div>
          <div class="label">Browser mode</div>
          <div class="desc">
            Adapts new-tab pages and virtual vs native tab groups automatically.
          </div>
        </div>
        <select
          :value="settings.browserMode"
          @change="
            emit(
              'updateSetting',
              'browserMode',
              ($event.target as HTMLSelectElement).value as Settings['browserMode']
            )
          "
        >
          <option value="auto">Auto-detect</option>
          <option value="chrome">Chrome</option>
          <option value="vivaldi">Vivaldi</option>
        </select>
      </div>
    </div>
  </section>
</template>

<style scoped>
.live-preview {
  border: 1px solid var(--border-strong);
  border-radius: 11px;
  background: var(--bg);
  overflow: hidden;
  box-shadow: var(--shadow-sm);
  font-size: var(--pv-font);
}

.pv-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 10px;
  background: var(--bg-subtle);
  border-bottom: 1px solid var(--border);
}

.pv-pills {
  display: flex;
  gap: 5px;
}

.pv-pill {
  --pill-color: var(--accent);
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 9px;
  border-radius: 7px;
  border: 1px solid color-mix(in srgb, var(--pill-color) 62%, var(--border));
  font-size: 12px;
  font-weight: 500;
  color: var(--text-muted);
}

.pv-pill.active {
  background: color-mix(in srgb, var(--pill-color) 15%, var(--surface));
  border-color: var(--pill-color);
  box-shadow: inset 0 0 0 0.5px var(--pill-color), var(--shadow-sm);
  color: var(--text);
}

.pv-pill.active .pv-cnt {
  color: var(--text);
  opacity: 0.82;
}

.pv-cnt {
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
  color: var(--text-muted);
}

.pv-utils {
  display: flex;
  gap: 6px;
  color: var(--text-muted);
}

.pv-util svg {
  width: var(--pv-ui-icon);
  height: var(--pv-ui-icon);
}

.pv-tree {
  padding: 7px 6px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.pv-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 7px;
  height: var(--pv-row-h);
  padding: 0 8px;
  border-radius: 7px;
  user-select: none;
}

.pv-row.active {
  background: var(--bg-active);
  cursor: pointer;
}

.pv-row.active::before {
  content: '';
  position: absolute;
  left: 0;
  top: 5px;
  bottom: 5px;
  width: 3px;
  border-radius: 0 3px 3px 0;
  background: var(--accent);
}

.pv-row.child {
  padding-left: 24px;
  color: var(--text-muted);
}

.pv-guide {
  position: absolute;
  left: 15px;
  top: -2px;
  bottom: -2px;
  width: 1px;
  background: var(--border-strong);
}

.pv-fold {
  width: max(22px, var(--pv-icon));
  height: max(22px, var(--pv-icon));
  border-radius: 5px;
  border: 1px solid var(--border-strong);
  background: var(--surface);
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.pv-fold svg {
  width: var(--pv-ctrl-icon);
  height: var(--pv-ctrl-icon);
  transition: transform 0.12s ease;
}

.pv-fold svg.folded {
  transform: rotate(-90deg);
}

.pv-fav svg {
  width: var(--pv-icon);
  height: var(--pv-icon);
}

.pv-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pv-badge {
  font-size: 11px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 99px;
  background: var(--surface);
  border: 1px solid var(--border);
  color: var(--accent);
}

.pv-close {
  display: inline-flex;
  color: var(--text-muted);
}

.pv-close svg {
  width: var(--pv-ctrl-icon);
  height: var(--pv-ctrl-icon);
}

.theme-block {
  padding: 15px 0 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.theme-block-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
}

.theme-head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.theme-editor {
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  background: var(--bg);
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 13px;
}

.theme-editor-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.theme-editor-title {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.editor-heading {
  font-weight: 600;
  font-size: 13px;
}

.theme-name-input {
  min-width: 190px;
  max-width: 240px;
  font-weight: 600;
}

.theme-editor-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.color-token-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(156px, 1fr));
  gap: 8px;
}

.token-cell {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 7px 9px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--surface);
}

.token-well {
  position: relative;
  width: 28px;
  height: 28px;
  flex-shrink: 0;
  cursor: pointer;
}

.token-well input[type='color'] {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
  border: none;
  padding: 0;
}

.token-swatch {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 6px;
  border: 1px solid rgba(128, 128, 128, 0.38);
}

.token-meta {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  flex: 1;
}

.token-label {
  font-size: 11px;
  font-weight: 500;
  color: var(--text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.token-hex-input {
  width: 100%;
  padding: 1px 4px;
  margin-left: -4px;
  border: 1px solid transparent;
  border-radius: 4px;
  background-color: transparent;
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--text);
  outline: none;
}

.token-hex-input:focus {
  border-color: var(--accent);
  background-color: var(--bg);
}

.theme-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}

.theme-card {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 8px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--bg);
  cursor: pointer;
  text-align: left;
  transition: border-color 0.12s ease, background-color 0.12s ease, box-shadow 0.12s ease;
}

.theme-card:hover {
  border-color: var(--border-strong);
  background: var(--bg-hover);
}

.theme-card.selected {
  border-color: var(--accent);
  box-shadow: 0 0 0 1.5px var(--accent);
  background: var(--surface);
}

.theme-card:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.tc-preview {
  height: 48px;
  border-radius: 6px;
  border: 1px solid;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.tc-split {
  flex-direction: row;
  border-color: var(--border);
}

.tc-half {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 5px;
}

.tc-half + .tc-half {
  border-left: 1px solid var(--border);
}

.tc-bar {
  height: 7px;
  border-radius: 2px;
  width: 70%;
}

.tc-row {
  height: 11px;
  border-radius: 3px;
  border-left: 3px solid;
}

.tc-top {
  height: 13px;
  padding: 0 5px;
  border-bottom: 1px solid;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.tc-pill {
  width: 24px;
  height: 6px;
  border-radius: 2px;
}

.tc-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
}

.tc-body {
  flex: 1;
  padding: 5px 6px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  justify-content: center;
}

.tc-active-line {
  height: 10px;
  border-radius: 3px;
  border-left: 2.5px solid;
  display: flex;
  align-items: center;
  padding: 0 5px;
}

.tc-muted-line {
  height: 6px;
  display: flex;
  align-items: center;
  padding-left: 10px;
}

.tc-ink {
  height: 3px;
  width: 68%;
  border-radius: 2px;
  opacity: 0.78;
}

.tc-ink.muted {
  width: 52%;
  opacity: 0.55;
}

.tc-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 0 2px;
}

.tc-name {
  font-size: 12px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tc-tag {
  font-size: 10.5px;
  color: var(--text-muted);
  flex-shrink: 0;
}

.vivaldi-theme-note {
  font-size: 12px;
  color: var(--text-muted);
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.vivaldi-theme-note code {
  padding: 2px 6px;
  border-radius: 5px;
  background: var(--bg-subtle);
  border: 1px solid var(--border);
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text);
}

.vivaldi-note-sub {
  opacity: 0.85;
}

.range-wrap {
  display: flex;
  align-items: center;
  gap: 10px;
}

.range-wrap input[type='range'] {
  width: 130px;
  accent-color: var(--accent);
  cursor: pointer;
}

.range-val {
  min-width: 36px;
  text-align: right;
  font-size: 12px;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

@media (max-width: 760px) {
  .theme-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
