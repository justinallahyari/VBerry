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

async function addMoveRule(panel: SavedPanel) {
  const pattern = (newRulePatterns.value[panel.id] ?? '').trim()
  if (!pattern) return
  const next = props.savedPanels.map(p =>
    p.id === panel.id
      ? { ...p, moveRules: [...p.moveRules, { id: uid('rule'), active: true, pattern }] }
      : p
  )
  newRulePatterns.value[panel.id] = ''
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
          Keep favorite groups pinned in your sidebar and route matching URLs into them
          automatically.
        </p>
      </div>
    </div>

    <div class="surface-panel padded-panel">
      <form class="add-panel-form" @submit.prevent="addSavedPanel">
        <input
          v-model="newPanelTitle"
          placeholder="Group name (e.g. Work, Docs, Shopping)"
          class="text-input"
        />
        <div class="swatch-strip" role="radiogroup" aria-label="New group color">
          <button
            v-for="c in CHROME_GROUP_COLORS"
            :key="c"
            type="button"
            class="mini-swatch"
            :class="{ selected: newPanelColor === c }"
            :style="{ background: `var(--grp-${c})` }"
            :title="colorLabel(c)"
            @click="newPanelColor = c"
          />
        </div>
        <button type="submit" class="btn-primary">Add group</button>
      </form>

      <div v-if="savedPanels.length === 0" class="empty-inline">
        No saved groups yet. Add one above to keep it pinned in your top bar or attach URL routing
        rules.
      </div>

      <div
        v-for="panel in savedPanels"
        :key="panel.id"
        class="panel-card"
        :style="{ '--panel-color': `var(--grp-${panel.color})` }"
      >
        <div class="panel-card-head">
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
              <button type="button" title="Remove rule" @click="removeMoveRule(panel, r.id)">
                ×
              </button>
            </div>
          </div>
          <form class="add-rule-form" @submit.prevent="addMoveRule(panel)">
            <input
              v-model="newRulePatterns[panel.id]"
              class="rule-input"
              placeholder="Domain or regex rule (e.g. github.com or /linear\.app/i)"
            />
            <button type="submit" class="btn-secondary">Add rule</button>
          </form>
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

.swatch-strip {
  display: flex;
  align-items: center;
  gap: 6px;
}

.mini-swatch {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: none;
  cursor: pointer;
  padding: 0;
}

.mini-swatch.selected {
  outline: 2px solid var(--text);
  outline-offset: 2px;
}

.empty-inline {
  padding: 12px 0 4px;
  color: var(--text-muted);
  font-size: 12.5px;
}

.panel-card {
  --panel-color: var(--accent);
  border: 1px solid color-mix(in srgb, var(--panel-color) 65%, var(--border));
  border-radius: 9px;
  padding: 12px 14px;
  background: var(--bg);
  margin-top: 10px;
}

.panel-card-head {
  display: flex;
  align-items: center;
  gap: 9px;
  margin-bottom: 10px;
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
  padding: 2px 9px;
  border-radius: 99px;
  background: var(--surface);
  border: 1px solid var(--border);
  font-size: 12px;
}

.rule-chip code {
  font-family: var(--font-mono);
  font-size: 11.5px;
}

.rule-chip button {
  border: none;
  background: transparent;
  cursor: pointer;
  color: var(--text-muted);
  padding: 0 2px;
}

.rule-chip button:hover {
  color: var(--danger);
}

.add-rule-form {
  display: flex;
  gap: 8px;
}

.rule-input {
  flex: 1;
  font-family: var(--font-mono);
  font-size: 12px;
}
</style>
