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
  getCustomThemePalette,
  getEffectivePresetPalette,
  isAutoThemeId,
  normalizeHex,
  parseHexRgb,
  prefersDarkScheme,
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

const themeEditorOpen = ref(false)
const autoEditVariant = ref<'light' | 'dark'>('light')

const THEME_COLOR_FIELDS: ReadonlyArray<{ key: keyof Omit<ThemeColors, 'scheme'>; label: string }> = [
  { key: 'bg', label: 'Background' },
  { key: 'surface', label: 'Raised surface' },
  { key: 'bgSubtle', label: 'Recessed tray' },
  { key: 'border', label: 'Border' },
  { key: 'text', label: 'Primary text' },
  { key: 'textMuted', label: 'Muted text' },
  { key: 'defaultAccent', label: 'Signal accent' },
]

const SIZE_SLIDERS: ReadonlyArray<{
  key: 'fontSize' | 'iconSize' | 'uiIconSize' | 'tabControlIconSize'
  label: string
  desc: string
  min: number
  max: number
}> = [
  {
    key: 'fontSize',
    label: 'Text size',
    desc: 'Font size in the side panel and Quick Search popup.',
    min: 10,
    max: 20,
  },
  {
    key: 'iconSize',
    label: 'Site icon size',
    desc: 'Favicon size on regular and pinned tabs.',
    min: 12,
    max: 28,
  },
  {
    key: 'uiIconSize',
    label: 'Panel button size',
    desc: 'Icon size for the panel buttons in the side panel and Quick Search bar.',
    min: 14,
    max: 26,
  },
  {
    key: 'tabControlIconSize',
    label: 'Close & fold icon size',
    desc: 'Close button and branch chevron size on each tab row.',
    min: 8,
    max: 20,
  },
]

const BEHAVIOR_TOGGLES: ReadonlyArray<{
  key: 'autoNestChildTabs' | 'showTabCounts' | 'autoCollapseInactiveGroups' | 'confirmCloseGroup'
  label: string
  desc: string
}> = [
  {
    key: 'autoNestChildTabs',
    label: 'Nest child tabs under their opener',
    desc: 'Links opened from a page automatically indent underneath it.',
  },
  {
    key: 'showTabCounts',
    label: 'Show tab counts on group tabs',
    desc: 'Display the number of open tabs next to each group name.',
  },
  {
    key: 'autoCollapseInactiveGroups',
    label: 'Collapse inactive groups in browser tab bar',
    desc: "Automatically collapse native Chrome tab groups you aren't viewing.",
  },
  {
    key: 'confirmCloseGroup',
    label: 'Confirm before closing all tabs in a group',
    desc: 'Ask before closing multiple tabs from a group menu.',
  },
]

const hasCustomSizing = computed(() =>
  SIZE_SLIDERS.some(s => props.settings[s.key] !== DEFAULT_SETTINGS[s.key])
)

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

const paletteCards = computed(() => [
  ...THEME_ORDER.map(id => {
    const p = getEffectivePresetPalette(id, props.settings.themeOverrides)
    return {
      ...p,
      tag: `${p.scheme === 'dark' ? 'Dark' : 'Light'}${p.isModifiedPreset ? ' (Edited)' : ''}`,
    }
  }),
  ...(props.settings.customThemes ?? []).map(ct => ({
    ...getCustomThemePalette(ct),
    tag: 'Custom',
  })),
])

const activePalette = computed(() => resolveThemePalette(props.settings, prefersDarkScheme()))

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
  return resolveEffectiveThemeId(props.settings.theme, prefersDarkScheme())
})

const editablePalette = computed(() =>
  activeCustomTheme.value
    ? getCustomThemePalette(activeCustomTheme.value)
    : getEffectivePresetPalette(editablePresetId.value, props.settings.themeOverrides)
)

let colorSaveTimer: ReturnType<typeof setTimeout> | undefined
function scheduleThemeSettingsSave(patch: Partial<Settings>, msg = 'Theme updated') {
  emit('patchLocalSettings', patch)
  applyVisualTheme({ ...props.settings, ...patch })
  clearTimeout(colorSaveTimer)
  colorSaveTimer = setTimeout(() => {
    void saveSettings(patch).then(() => emit('status', msg))
  }, 120)
}

async function commitThemePatch(patch: Partial<Settings>, msg: string) {
  emit('patchLocalSettings', patch)
  applyVisualTheme({ ...props.settings, ...patch })
  await saveSettings(patch)
  emit('status', msg)
}

function selectTheme(id: ThemeId) {
  if (isAutoThemeId(id)) {
    autoEditVariant.value = prefersDarkScheme() ? 'dark' : 'light'
  }
  emit('updateSetting', 'theme', id)
}

function toggleThemeEditor() {
  if (!themeEditorOpen.value && isAutoThemeId(props.settings.theme)) {
    autoEditVariant.value = prefersDarkScheme() ? 'dark' : 'light'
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
  themeEditorOpen.value = true
  await commitThemePatch(
    { customThemes: [...props.settings.customThemes, created], theme: created.id },
    'Custom theme created'
  )
}

async function deleteActiveCustomTheme() {
  const cur = activeCustomTheme.value
  if (!cur) return
  const fallbackTheme: ThemeId = props.vivaldiDetected ? 'vivaldi' : 'auto'
  await commitThemePatch(
    {
      customThemes: props.settings.customThemes.filter(t => t.id !== cur.id),
      theme: fallbackTheme,
    },
    'Custom theme removed'
  )
}

function updateCustomThemeName(name: string) {
  const cur = activeCustomTheme.value
  if (!cur) return
  const nextCustom = props.settings.customThemes.map(t =>
    t.id === cur.id ? { ...t, name: name.trim() || 'Custom theme' } : t
  )
  scheduleThemeSettingsSave({ customThemes: nextCustom })
}

function updateEditableThemeField(patch: Partial<ThemeColors>) {
  if (activeCustomTheme.value) {
    const curId = activeCustomTheme.value.id
    const nextCustom = props.settings.customThemes.map(t =>
      t.id === curId ? { ...t, ...patch } : t
    )
    scheduleThemeSettingsSave({ customThemes: nextCustom })
    return
  }
  const pid = editablePresetId.value
  scheduleThemeSettingsSave({
    themeOverrides: {
      ...props.settings.themeOverrides,
      [pid]: { ...(props.settings.themeOverrides[pid] ?? {}), ...patch },
    },
  })
}

function updateEditableThemeScheme(scheme: 'light' | 'dark') {
  updateEditableThemeField({ scheme })
}

function updateEditableThemeColor(key: keyof Omit<ThemeColors, 'scheme'>, rawValue: string) {
  const trimmed = rawValue.trim()
  if (!parseHexRgb(trimmed)) return
  const hex = normalizeHex(trimmed, editablePalette.value[key])
  updateEditableThemeField({ [key]: hex })
}

async function resetPresetCustomization() {
  const pid = editablePresetId.value
  if (!props.settings.themeOverrides[pid]) return
  const nextOverrides = { ...props.settings.themeOverrides }
  delete nextOverrides[pid]
  await commitThemePatch({ themeOverrides: nextOverrides }, 'Preset reset')
}

async function resetSizing() {
  const patch: Partial<Settings> = {}
  for (const s of SIZE_SLIDERS) patch[s.key] = DEFAULT_SETTINGS[s.key]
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
          Tune theme, typography, icon proportions, and tab behavior.
        </p>
      </div>
      <button v-if="hasCustomSizing" type="button" class="btn-secondary" @click="resetSizing">
        Reset sizes
      </button>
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
            role="radio"
            class="theme-card"
            :class="{ selected: settings.theme === ag.id }"
            :aria-checked="settings.theme === ag.id"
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
            v-for="tc in paletteCards"
            :key="tc.id"
            type="button"
            role="radio"
            class="theme-card"
            :class="{ selected: settings.theme === tc.id }"
            :aria-checked="settings.theme === tc.id"
            :title="tc.tagline"
            @click="selectTheme(tc.id)"
          >
            <div class="tc-preview" :style="{ background: tc.bg, borderColor: tc.border }">
              <div class="tc-top" :style="{ background: tc.bgSubtle, borderColor: tc.border }">
                <span class="tc-pill" :style="{ background: tc.surface }" />
                <span class="tc-dot" :style="{ background: tc.defaultAccent }" />
              </div>
              <div class="tc-body">
                <div
                  class="tc-active-line"
                  :style="{ background: tc.surface, borderLeftColor: tc.defaultAccent }"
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
              <span class="tc-tag">{{ tc.tag }}</span>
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
                    role="radio"
                    class="seg-btn"
                    :class="{ active: autoEditVariant === 'light' }"
                    :aria-checked="autoEditVariant === 'light'"
                    @click="autoEditVariant = 'light'"
                  >
                    Light variant
                  </button>
                  <button
                    type="button"
                    role="radio"
                    class="seg-btn"
                    :class="{ active: autoEditVariant === 'dark' }"
                    :aria-checked="autoEditVariant === 'dark'"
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
                  role="radio"
                  class="seg-btn"
                  :class="{ active: editablePalette.scheme === 'light' }"
                  :aria-checked="editablePalette.scheme === 'light'"
                  @click="updateEditableThemeScheme('light')"
                >
                  Light
                </button>
                <button
                  type="button"
                  role="radio"
                  class="seg-btn"
                  :class="{ active: editablePalette.scheme === 'dark' }"
                  :aria-checked="editablePalette.scheme === 'dark'"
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

      <div v-for="slider in SIZE_SLIDERS" :key="slider.key" class="setting-row">
        <div>
          <div class="label">{{ slider.label }}</div>
          <div class="desc">{{ slider.desc }}</div>
        </div>
        <div class="range-wrap">
          <input
            type="range"
            :aria-label="slider.label"
            :min="slider.min"
            :max="slider.max"
            step="1"
            :value="settings[slider.key]"
            @input="
              emit('updateSetting', slider.key, Number(($event.target as HTMLInputElement).value))
            "
          />
          <span class="range-val">{{ settings[slider.key] }}px</span>
        </div>
      </div>

      <label v-for="toggle in BEHAVIOR_TOGGLES" :key="toggle.key" class="setting-row check-row">
        <div>
          <div class="label">{{ toggle.label }}</div>
          <div class="desc">{{ toggle.desc }}</div>
        </div>
        <input
          type="checkbox"
          class="vb-switch"
          :checked="settings[toggle.key]"
          @change="emit('updateSetting', toggle.key, ($event.target as HTMLInputElement).checked)"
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
.theme-block {
  padding: 16px 0 14px;
  display: flex;
  flex-direction: column;
  gap: 13px;
}

.theme-block-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
}

.theme-block-head > div:first-child {
  flex: 1;
  min-width: min(220px, 100%);
}

.theme-head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.theme-editor {
  border: 1px solid var(--border-strong);
  border-radius: 11px;
  background: var(--bg-subtle);
  box-shadow: var(--well-shadow);
  padding: 15px;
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
  background: var(--surface);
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
  border-radius: 9px;
  border: 1px solid var(--border);
  background: var(--surface);
  box-shadow: var(--raise-shadow);
}

.token-well {
  position: relative;
  width: 30px;
  height: 30px;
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
  border-radius: 7px;
  border: 1px solid rgba(128, 128, 128, 0.42);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.25);
}

.token-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1;
}

.token-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.token-hex-input {
  width: 100%;
  padding: 2px 5px;
  margin-left: -4px;
  border: 1px solid transparent;
  border-radius: 5px;
  background-color: transparent;
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--text);
  outline: none;
}

.token-hex-input:focus {
  border-color: var(--accent);
  background-color: var(--bg-subtle);
  box-shadow: var(--well-shadow);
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
  box-shadow: var(--raise-shadow);
  cursor: pointer;
  text-align: left;
  transition: border-color 0.12s ease, background-color 0.12s ease, box-shadow 0.12s ease,
    transform 0.08s ease;
}

.theme-card:hover {
  border-color: var(--border-strong);
  box-shadow: var(--raise-shadow-hover);
  transform: translateY(-1px);
}

.theme-card:active {
  transform: translateY(1px);
  box-shadow: var(--press-shadow);
}

.theme-card.selected {
  padding: 7px;
  border: 2px solid var(--accent);
  box-shadow: var(--raise-shadow-hover);
  background: var(--surface);
}

.theme-card:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.tc-preview {
  height: 50px;
  border-radius: 7px;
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
  height: 14px;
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
  height: 11px;
  border-radius: 3px;
  border-left: 3px solid;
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
  padding: 2px 7px;
  border-radius: 5px;
  background: var(--bg-subtle);
  border: 1px solid var(--border);
  box-shadow: var(--well-shadow);
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text);
}

.vivaldi-note-sub {
  opacity: 0.85;
}

@media (max-width: 780px) {
  .theme-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
