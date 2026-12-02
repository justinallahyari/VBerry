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
const isDropActive = ref(false)
const importOpts = ref({
  importPanels: true,
  importSnapshots: true,
  importSettings: true,
  importCustomCss: true,
})

async function inspectFile(file: File) {
  importError.value = ''
  importResult.value = null
  importPreview.value = null
  try {
    const text = await file.text()
    importPreview.value = inspectImportJson(text)
  } catch (err) {
    importError.value = err instanceof Error ? err.message : 'Could not read that backup file.'
  }
}

async function onFileSelected(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  await inspectFile(file)
}

async function onFileDrop(e: DragEvent) {
  isDropActive.value = false
  const file = e.dataTransfer?.files?.[0]
  if (!file) return
  await inspectFile(file)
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
          Switching from Sidebery or moving computers? Drop a JSON backup into the bay below to
          preview and import your groups, snapshots, and preferences.
        </p>
      </div>
    </div>

    <div class="surface-panel padded-panel">
      <div
        class="drop-zone"
        :class="{ active: isDropActive }"
        @dragover.prevent="isDropActive = true"
        @dragleave="isDropActive = false"
        @drop.prevent="onFileDrop"
      >
        <div class="drop-copy">
          <div class="drop-title">Import VBerry or Sidebery JSON backup</div>
          <div class="drop-sub">
            Drag and drop a <code>.json</code> file here, or choose one from your computer. You’ll
            get a checklist before anything changes.
          </div>
        </div>
        <div class="row-actions">
          <label class="file-btn">
            Choose JSON file…
            <input
              type="file"
              accept=".json,application/json"
              class="sr-only-input"
              @change="onFileSelected"
            />
          </label>
          <button type="button" class="btn-secondary" @click="exportData">
            Export VBerry backup
          </button>
        </div>
      </div>

      <div v-if="importError" class="alert error">{{ importError }}</div>

      <div v-if="importPreview" class="preview-box">
        <div class="preview-head">
          Ready to import <strong>{{ FORMAT_LABELS[importPreview.format] }}</strong>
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
        <span v-if="importResult.settingsImported"> — Preferences updated</span>
        <span v-if="importResult.customCssImported"> — Custom CSS applied</span>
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
.drop-zone {
  padding: 16px 18px;
  border-radius: 11px;
  border: 1.5px dashed var(--border-strong);
  background: var(--bg-subtle);
  box-shadow: var(--well-shadow);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  transition:
    border-color var(--dur-fast) var(--ease-snap),
    background-color var(--dur-fast) var(--ease-snap),
    box-shadow var(--dur-fast) var(--ease-snap);
}

.file-btn {
  position: relative;
  overflow: hidden;
}

.sr-only-input {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.drop-zone.active {
  border-style: solid;
  border-color: var(--accent);
  background: var(--accent-soft);
  box-shadow: var(--well-focus);
}

.drop-copy {
  flex: 1;
  min-width: 220px;
}

.drop-title {
  font-size: 13.5px;
  font-weight: 650;
  color: var(--text);
}

.drop-sub {
  margin-top: 3px;
  font-size: 12px;
  color: var(--text-muted);
  line-height: 1.5;
}

.drop-sub code {
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--surface);
  border: 1px solid var(--border-strong);
  box-shadow: var(--kbd-shadow);
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text);
}

.alert {
  margin-top: 12px;
  padding: 10px 13px;
  border-radius: 9px;
  font-size: 12.5px;
  font-weight: 500;
  animation: vb-slide-down var(--dur-fast) var(--ease-out);
}

.alert.error {
  background: var(--danger-soft);
  border: 1px solid color-mix(in srgb, var(--danger) 35%, transparent);
  color: var(--danger);
}

.alert.success {
  background: var(--success-soft);
  border: 1px solid color-mix(in srgb, var(--success) 35%, transparent);
  color: var(--success);
}

.preview-box {
  margin-top: 12px;
  padding: 14px 16px;
  border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--accent) 45%, var(--border-strong));
  background: var(--bg);
  box-shadow: var(--raise-shadow);
  display: flex;
  flex-direction: column;
  gap: 8px;
  animation: vb-pop-in var(--dur-fast) var(--ease-out);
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
  font-weight: 600;
  font-size: 13px;
}

.css-box {
  width: 100%;
  padding: 11px 13px;
  border: 1px solid var(--border-strong);
  border-radius: 9px;
  background: var(--bg-subtle);
  box-shadow: var(--well-shadow);
  font-family: var(--font-mono);
  font-size: 12px;
  resize: vertical;
  outline: none;
  transition: border-color var(--dur-fast) var(--ease-snap), box-shadow var(--dur-fast) var(--ease-snap);
}
</style>
