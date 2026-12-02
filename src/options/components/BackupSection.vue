<script setup lang="ts">
import { ref } from 'vue'
import { downloadTextFile } from '@/shared/storage'
import {
  executeImport,
  exportBackupJson,
  inspectImportJson,
  type ImportPreview,
  type ImportResult,
} from '@/shared/sidebery-import'

defineProps<{
  customCss: string
}>()

const emit = defineEmits<{
  'update:customCss': [css: string]
  imported: []
  status: [msg: string]
}>()

const FORMAT_LABELS: Record<ImportPreview['format'], string> = {
  'vberry-backup': 'VBerry backup',
  'sidebery-backup': 'Sidebery backup',
  'sidebery-snapshot': 'Sidebery snapshot',
}

const importPreview = ref<ImportPreview | null>(null)
const importError = ref('')
const importResult = ref<ImportResult | null>(null)
const importOpts = ref({
  importPanels: true,
  importSnapshots: true,
  importSettings: true,
  importCustomCss: true,
})

async function onFileSelected(e: Event) {
  importError.value = ''
  importResult.value = null
  importPreview.value = null

  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return

  try {
    const text = await file.text()
    importPreview.value = inspectImportJson(text)
  } catch (err) {
    importError.value = err instanceof Error ? err.message : 'Could not read that backup file.'
  }
}

async function runImport() {
  if (!importPreview.value) return
  importError.value = ''
  try {
    importResult.value = await executeImport(importPreview.value, importOpts.value)
    importPreview.value = null
    emit('imported')
    emit('status', 'Import complete')
  } catch (err) {
    importError.value = err instanceof Error ? err.message : 'Import failed.'
  }
}

async function exportData() {
  const { filename, json } = await exportBackupJson()
  downloadTextFile(filename, json, 'application/json')
  emit('status', 'Backup exported')
}
</script>

<template>
  <section id="sec-backup" class="section-block">
    <div class="section-head">
      <div>
        <h2>Backup, Sidebery import &amp; CSS</h2>
        <p class="hint">
          Export your complete VBerry setup, migrate groups and snapshots from Sidebery, or add
          custom sidebar styles.
        </p>
      </div>
    </div>

    <div class="surface-panel padded-panel">
      <div class="row-actions">
        <label class="file-btn">
          Import backup JSON…
          <input type="file" accept=".json,application/json" hidden @change="onFileSelected" />
        </label>
        <button type="button" class="btn-secondary" @click="exportData">
          Export VBerry backup
        </button>
      </div>

      <div v-if="importError" class="alert error">{{ importError }}</div>

      <div v-if="importPreview" class="preview-box">
        <div class="preview-head">
          Detected <strong>{{ FORMAT_LABELS[importPreview.format] }}</strong>
        </div>
        <label v-if="importPreview.panelsCount > 0" class="check">
          <input v-model="importOpts.importPanels" type="checkbox" />
          {{ importPreview.panelsCount }} saved group(s) with colors &amp; auto-sorting rules
        </label>
        <label v-if="importPreview.snapshotsCount > 0" class="check">
          <input v-model="importOpts.importSnapshots" type="checkbox" />
          {{ importPreview.snapshotsCount }} tab snapshot(s)
        </label>
        <label v-if="importPreview.hasSettings" class="check">
          <input v-model="importOpts.importSettings" type="checkbox" />
          Theme, density, and tab preferences
        </label>
        <label v-if="importPreview.hasCustomCss" class="check">
          <input v-model="importOpts.importCustomCss" type="checkbox" />
          Custom sidebar CSS
        </label>
        <div class="preview-actions">
          <button type="button" class="btn-primary" @click="runImport">Import selected</button>
          <button type="button" class="btn-secondary" @click="importPreview = null">Cancel</button>
        </div>
      </div>

      <div v-if="importResult" class="alert success">
        Imported {{ importResult.panelsImported }} group(s) and
        {{ importResult.snapshotsImported }} snapshot(s)
        <span v-if="importResult.settingsImported"> · Preferences updated</span>
        <span v-if="importResult.customCssImported"> · Custom CSS applied</span>
      </div>

      <div class="css-section">
        <label class="css-label" for="custom-css-input">Custom sidebar CSS</label>
        <textarea
          id="custom-css-input"
          class="css-box"
          rows="5"
          placeholder="/* Optional CSS rules injected into the VBerry sidebar & popup */"
          :value="customCss"
          @change="emit('update:customCss', ($event.target as HTMLTextAreaElement).value)"
        />
      </div>
    </div>
  </section>
</template>

<style scoped>
.alert {
  margin-top: 12px;
  padding: 9px 12px;
  border-radius: 8px;
  font-size: 12.5px;
}

.alert.error {
  background: var(--danger-soft);
  color: var(--danger);
}

.alert.success {
  background: var(--success-soft);
  color: var(--success);
}

.preview-box {
  margin-top: 12px;
  padding: 13px 15px;
  border-radius: 9px;
  border: 1px solid var(--border-strong);
  background: var(--bg);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.preview-head {
  font-size: 13px;
}

.check {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  font-size: 12.5px;
}

.check input {
  accent-color: var(--accent);
}

.preview-actions {
  display: flex;
  gap: 8px;
  margin-top: 4px;
}

.css-section {
  margin-top: 18px;
  padding-top: 16px;
  border-top: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.css-label {
  font-weight: 500;
  font-size: 13px;
}

.css-box {
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  background: var(--bg);
  font-family: var(--font-mono);
  font-size: 12px;
  resize: vertical;
  outline: none;
}
</style>
