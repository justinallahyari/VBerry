<script setup lang="ts">
import { ref } from 'vue'
import { CHROME_GROUP_COLORS, type ChromeGroupColor, type SavedPanel } from '@/shared/types'
import { saveSavedPanels, uid } from '@/shared/storage'

const props = defineProps<{
  savedPanels: SavedPanel[]
}>()

const emit = defineEmits<{
  'update:savedPanels': [panels: SavedPanel[]]
  status: [msg: string]
}>()

const newPanelTitle = ref('')
const newPanelColor = ref<ChromeGroupColor>('blue')
const newRulePatterns = ref<Record<string, string>>({})

const STARTER_GROUPS: ReadonlyArray<{ title: string; color: ChromeGroupColor; rule: string }> = [
  { title: 'Work', color: 'blue', rule: 'github.com' },
  { title: 'Research', color: 'purple', rule: 'wikipedia.org' },
  { title: 'Reading', color: 'green', rule: 'substack.com' },
]

const EXAMPLE_PATTERNS = ['github.com', 'docs.google.com', 'figma.com', 'linear.app']

function colorLabel(color: ChromeGroupColor): string {
  return color.charAt(0).toUpperCase() + color.slice(1)
}

async function commitPanels(next: SavedPanel[], msg: string) {
  emit('update:savedPanels', next)
  await saveSavedPanels(next)
  emit('status', msg)
}

async function addSavedPanel() {
  const title = newPanelTitle.value.trim()
  if (!title) return
  const next = [
    ...props.savedPanels,
    { id: uid('panel'), title, color: newPanelColor.value, moveRules: [] },
  ]
  newPanelTitle.value = ''
  await commitPanels(next, 'Group added')
}

async function addStarterGroup(starter: (typeof STARTER_GROUPS)[number]) {
  const next: SavedPanel[] = [
    ...props.savedPanels,
    {
      id: uid('panel'),
      title: starter.title,
      color: starter.color,
      moveRules: [{ id: uid('rule'), active: true, pattern: starter.rule }],
    },
  ]
  await commitPanels(next, `${starter.title} group created`)
}

async function removeSavedPanel(id: string) {
  await commitPanels(
    props.savedPanels.filter(p => p.id !== id),
    'Group removed'
  )
}

async function updatePanelColor(panel: SavedPanel, color: ChromeGroupColor) {
  const next = props.savedPanels.map(p => (p.id === panel.id ? { ...p, color } : p))
  await commitPanels(next, 'Saved')
}

async function addMoveRule(panel: SavedPanel, explicitPattern?: string) {
  const pattern = (explicitPattern ?? newRulePatterns.value[panel.id] ?? '').trim()
  if (!pattern) return
  if (panel.moveRules.some(r => r.pattern === pattern)) return
  const next = props.savedPanels.map(p =>
    p.id === panel.id
      ? { ...p, moveRules: [...p.moveRules, { id: uid('rule'), active: true, pattern }] }
      : p
  )
  if (!explicitPattern) {
    newRulePatterns.value[panel.id] = ''
  }
  await commitPanels(next, 'Rule added')
}

async function removeMoveRule(panel: SavedPanel, ruleId: string) {
  const next = props.savedPanels.map(p =>
    p.id === panel.id ? { ...p, moveRules: p.moveRules.filter(r => r.id !== ruleId) } : p
  )
  await commitPanels(next, 'Rule removed')
}
</script>

<template>
  <section id="sec-groups" class="section-block">
    <div class="section-head">
      <div>
        <h2>Saved groups &amp; auto-sorting</h2>
        <p class="hint">
          Keep favorite workspaces pinned in your sidebar and route matching URLs into them
          automatically whenever you open a link.
        </p>
      </div>
    </div>

    <div class="surface-panel padded-panel">
      <form class="add-panel-form" @submit.prevent="addSavedPanel">
        <input
          v-model="newPanelTitle"
          placeholder="Group name (e.g. Work, Docs, Shopping)"
          aria-label="New group name"
          class="text-input"
        />
        <div class="swatch-well" role="radiogroup" aria-label="New group color">
          <button
            v-for="c in CHROME_GROUP_COLORS"
            :key="c"
            type="button"
            role="radio"
            class="mini-swatch"
            :class="{ selected: newPanelColor === c }"
            :style="{ background: `var(--grp-${c})` }"
            :title="colorLabel(c)"
            :aria-label="colorLabel(c)"
            :aria-checked="newPanelColor === c"
            @click="newPanelColor = c"
          />
        </div>
        <button type="submit" class="btn-primary">Add group</button>
      </form>

      <div v-if="savedPanels.length === 0" class="empty-starter">
        <div class="starter-title">Start with a template workspace</div>
        <p class="starter-sub">
          Click any starter below to add a pinned group with a sample URL rule you can edit anytime.
        </p>
        <div class="starter-row">
          <button
            v-for="st in STARTER_GROUPS"
            :key="st.title"
            type="button"
            class="starter-chip"
            :style="{ '--st-color': `var(--grp-${st.color})` }"
            @click="addStarterGroup(st)"
          >
            <span class="st-bar" />
            <span class="st-name">+ {{ st.title }}</span>
            <code class="st-rule">{{ st.rule }}</code>
          </button>
        </div>
      </div>

      <div
        v-for="panel in savedPanels"
        :key="panel.id"
        class="panel-card"
        :style="{ '--panel-color': `var(--grp-${panel.color})` }"
      >
        <div class="panel-card-head">
          <span class="panel-bar-rail" aria-hidden="true" />
          <strong>{{ panel.title }}</strong>
          <select
            :value="panel.color"
            aria-label="Group color"
            @change="
              updatePanelColor(panel, ($event.target as HTMLSelectElement).value as ChromeGroupColor)
            "
          >
            <option v-for="c in CHROME_GROUP_COLORS" :key="c" :value="c">
              {{ colorLabel(c) }}
            </option>
          </select>
          <button type="button" class="btn-danger-ghost" @click="removeSavedPanel(panel.id)">
            Remove
          </button>
        </div>

        <div class="rules-list">
          <div v-if="panel.moveRules.length" class="rule-chips">
            <div v-for="r in panel.moveRules" :key="r.id" class="rule-chip">
              <code>{{ r.pattern }}</code>
              <button
                type="button"
                class="rule-remove"
                title="Remove rule"
                :aria-label="`Remove rule ${r.pattern}`"
                @click="removeMoveRule(panel, r.id)"
              >
                <svg viewBox="0 0 12 12" aria-hidden="true">
                  <path
                    d="m3 3 6 6m0-6-6 6"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.7"
                    stroke-linecap="round"
                  />
                </svg>
              </button>
            </div>
          </div>
          <form class="add-rule-form" @submit.prevent="addMoveRule(panel)">
            <input
              v-model="newRulePatterns[panel.id]"
              class="rule-input"
              :aria-label="`Add auto-sort rule for ${panel.title}`"
              placeholder="Domain or regex rule (e.g. github.com or /linear\.app/i)"
            />
            <button type="submit" class="btn-secondary">Add rule</button>
          </form>
          <div v-if="panel.moveRules.length === 0" class="example-row">
            <span class="example-label">Quick examples:</span>
            <button
              v-for="ex in EXAMPLE_PATTERNS"
              :key="ex"
              type="button"
              class="example-btn"
              @click="addMoveRule(panel, ex)"
            >
              + {{ ex }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.add-panel-form {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 14px;
  flex-wrap: wrap;
}

.swatch-well {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 9px;
  border-radius: 9px;
  background: var(--bg-subtle);
  border: 1px solid var(--border);
  box-shadow: var(--well-shadow);
}

.mini-swatch {
  width: 19px;
  height: 19px;
  border-radius: 50%;
  border: 1px solid rgba(0, 0, 0, 0.18);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.35), 0 1px 2px rgba(0, 0, 0, 0.16);
  cursor: pointer;
  padding: 0;
  transition: transform var(--dur-instant) var(--ease-snap);
}

.mini-swatch:hover {
  transform: scale(1.12);
}

.mini-swatch.selected {
  outline: 2px solid var(--text);
  outline-offset: 2px;
}

.mini-swatch:focus-visible,
.starter-chip:focus-visible,
.example-btn:focus-visible,
.rule-remove:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.empty-starter {
  padding: 16px;
  border-radius: 11px;
  border: 1.5px dashed var(--border-strong);
  background: var(--bg-subtle);
  box-shadow: var(--well-shadow);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.starter-title {
  font-size: 13px;
  font-weight: 650;
  color: var(--text);
}

.starter-sub {
  margin: 0;
  font-size: 12px;
  color: var(--text-muted);
}

.starter-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 2px;
}

.starter-chip {
  --st-color: var(--accent);
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 6px 11px 6px 9px;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--st-color) 48%, var(--border-strong));
  background: var(--surface);
  box-shadow: var(--raise-shadow);
  cursor: pointer;
  font-size: 12px;
  font-weight: 600;
  color: var(--text);
  transition:
    background-color var(--dur-instant) var(--ease-snap),
    border-color var(--dur-instant) var(--ease-snap),
    box-shadow var(--dur-instant) var(--ease-snap),
    transform var(--dur-instant) var(--ease-snap);
}

.starter-chip:hover {
  border-color: var(--st-color);
  box-shadow: var(--raise-shadow-hover);
  transform: translateY(-1px);
}

.starter-chip:active {
  transform: translateY(1px);
  box-shadow: var(--press-shadow);
}

.st-bar {
  width: 3.5px;
  height: 14px;
  border-radius: var(--r-pill);
  background: var(--st-color);
  flex-shrink: 0;
}

.st-rule {
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 500;
  color: var(--text-muted);
}

.panel-card {
  --panel-color: var(--accent);
  position: relative;
  border: 1px solid color-mix(in srgb, var(--panel-color) 48%, var(--border-strong));
  border-radius: 11px;
  padding: 13px 15px;
  background: var(--bg);
  box-shadow: var(--raise-shadow);
  margin-top: 11px;
  animation: vb-pop-in var(--dur-fast) var(--ease-out);
}

.panel-card-head {
  display: flex;
  align-items: center;
  gap: 9px;
  margin-bottom: 10px;
  flex-wrap: wrap;
}

.panel-bar-rail {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--panel-color);
  flex-shrink: 0;
}

.panel-card-head strong {
  flex: 1;
  font-size: 13.5px;
}

.rules-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.rule-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.rule-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 10px;
  border-radius: var(--r-pill);
  background: var(--surface);
  border: 1px solid var(--border-strong);
  box-shadow: var(--raise-shadow);
  font-size: 12px;
  animation: vb-pop-in var(--dur-instant) var(--ease-snap);
}

.rule-chip code {
  font-family: var(--font-mono);
  font-size: 11.5px;
}

.rule-remove {
  border: none;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  width: 16px;
  height: 16px;
  border-radius: 4px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.rule-remove svg {
  width: 10px;
  height: 10px;
}

.rule-remove:hover {
  color: var(--danger);
}

.add-rule-form {
  display: flex;
  gap: 8px;
}

.rule-input {
  flex: 1;
  min-width: 0;
}

.example-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 2px;
}

.example-label {
  font-size: 11.5px;
  color: var(--text-muted);
  font-weight: 500;
}

.example-btn {
  padding: 3px 8px;
  border-radius: 6px;
  border: 1px dashed var(--border-strong);
  background: var(--surface);
  color: var(--text-muted);
  font-family: var(--font-mono);
  font-size: 11px;
  cursor: pointer;
  transition:
    border-color var(--dur-instant) var(--ease-snap),
    color var(--dur-instant) var(--ease-snap),
    box-shadow var(--dur-instant) var(--ease-snap);
}

.example-btn:hover {
  border-style: solid;
  border-color: var(--accent);
  color: var(--accent);
  box-shadow: var(--raise-shadow);
}
</style>
