<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import type { BookmarkFolderOption } from '@/shared/bookmarks'

export interface BookmarkModalState {
  mode: 'add-bookmark' | 'edit-bookmark' | 'add-folder' | 'edit-folder'
  nodeId?: string
  originalParentId?: string
  title: string
  url: string
  parentId: string
  index?: number
  focusField?: 'title' | 'parent'
}

const props = defineProps<{
  modal: BookmarkModalState | null
  folders: BookmarkFolderOption[]
  activeTab?: { title?: string; url?: string } | null
}>()

const emit = defineEmits<{
  close: []
  submit: []
  'update:title': [value: string]
  'update:url': [value: string]
  'update:parentId': [value: string]
}>()

const dialogRef = ref<HTMLFormElement | null>(null)
const titleInputRef = ref<HTMLInputElement | null>(null)
const folderSelectRef = ref<HTMLSelectElement | null>(null)
let previousFocus: HTMLElement | null = null

watch(
  () => props.modal,
  async (m, prev) => {
    if (m && !prev) {
      previousFocus = document.activeElement as HTMLElement | null
      await nextTick()
      if (m.focusField === 'parent') {
        folderSelectRef.value?.focus()
      } else {
        titleInputRef.value?.focus()
        titleInputRef.value?.select()
      }
    } else if (!m && prev) {
      previousFocus?.focus?.()
      previousFocus = null
    }
  }
)

function onDialogKeyDown(e: KeyboardEvent) {
  if (e.key !== 'Tab' || !dialogRef.value) return
  const focusables = Array.from(
    dialogRef.value.querySelectorAll<HTMLElement>(
      'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)'
    )
  )
  if (!focusables.length) return
  const first = focusables[0]
  const last = focusables[focusables.length - 1]
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault()
    first.focus()
  }
}

function fillActiveTab() {
  if (!props.activeTab?.url) return
  emit('update:title', props.activeTab.title || props.activeTab.url)
  emit('update:url', props.activeTab.url)
}

function modalHeading(mode: BookmarkModalState['mode']): string {
  if (mode === 'add-bookmark') return 'Add bookmark'
  if (mode === 'edit-bookmark') return 'Edit bookmark'
  if (mode === 'add-folder') return 'New folder'
  return 'Edit folder'
}

function submitLabel(mode: BookmarkModalState['mode']): string {
  if (mode === 'add-bookmark') return 'Add bookmark'
  if (mode === 'add-folder') return 'Create folder'
  return 'Save changes'
}

function folderLabel(f: BookmarkFolderOption): string {
  return `${'\u00A0\u00A0'.repeat(f.level)}${f.level > 0 ? '└ ' : ''}${f.title}`
}
</script>

<template>
  <div v-if="props.modal" class="modal-backdrop" @click.self="emit('close')">
    <form
      ref="dialogRef"
      class="modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bookmark-modal-title"
      @submit.prevent="emit('submit')"
      @keydown.esc.stop="emit('close')"
      @keydown="onDialogKeyDown"
    >
      <div class="modal-head">
        <div id="bookmark-modal-title" class="modal-title">{{ modalHeading(props.modal.mode) }}</div>
        <button
          v-if="props.modal.mode === 'add-bookmark' && props.activeTab?.url"
          type="button"
          class="fill-btn"
          title="Fill with the current tab's title and URL"
          @click="fillActiveTab"
        >
          Use current tab
        </button>
      </div>

      <label class="field">
        <span class="field-label">Name</span>
        <input
          ref="titleInputRef"
          :value="props.modal.title"
          class="modal-input"
          :placeholder="
            props.modal.mode === 'add-folder' || props.modal.mode === 'edit-folder'
              ? 'Folder name'
              : 'Page title'
          "
          required
          @input="emit('update:title', ($event.target as HTMLInputElement).value)"
        />
      </label>

      <label
        v-if="props.modal.mode === 'add-bookmark' || props.modal.mode === 'edit-bookmark'"
        class="field"
      >
        <span class="field-label">URL</span>
        <input
          :value="props.modal.url"
          class="modal-input"
          placeholder="https://example.com"
          required
          @input="emit('update:url', ($event.target as HTMLInputElement).value)"
        />
      </label>

      <label v-if="props.folders.length" class="field">
        <span class="field-label">Folder</span>
        <select
          ref="folderSelectRef"
          :value="props.modal.parentId"
          class="modal-select"
          @change="emit('update:parentId', ($event.target as HTMLSelectElement).value)"
        >
          <option v-for="f in props.folders" :key="f.id" :value="f.id">
            {{ folderLabel(f) }}
          </option>
        </select>
      </label>

      <div class="modal-actions">
        <button type="button" class="btn-ghost" @click="emit('close')">Cancel</button>
        <button type="submit" class="btn-primary">
          {{ submitLabel(props.modal.mode) }}
        </button>
      </div>
    </form>
  </div>
</template>

<style scoped>
.modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(12, 15, 22, 0.5);
  backdrop-filter: blur(2px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 40;
}

.modal {
  width: min(320px, calc(100vw - 24px));
  background: var(--surface);
  border: 1px solid var(--border-strong);
  border-radius: 12px;
  padding: 16px;
  box-shadow: var(--shadow);
  display: flex;
  flex-direction: column;
  gap: 12px;
  animation: vb-pop-in var(--dur-fast) var(--ease-out);
}

.modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.modal-title {
  font-weight: 650;
  font-size: 14px;
  letter-spacing: -0.01em;
}

.fill-btn {
  border: 1px solid color-mix(in srgb, var(--accent) 45%, var(--border-strong));
  border-radius: 6px;
  background: var(--surface);
  color: var(--accent);
  box-shadow: var(--raise-shadow);
  padding: 3.5px 9px;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}

.fill-btn:hover {
  background: var(--accent-soft);
  border-color: var(--accent);
}

.fill-btn:active {
  transform: translateY(1px);
  box-shadow: var(--press-shadow);
}

.field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.field-label {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-muted);
}

.modal-input {
  width: 100%;
  padding: 8px 10px;
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  background-color: var(--bg-subtle);
  box-shadow: var(--well-shadow);
  outline: none;
  font-size: 12.5px;
  transition: border-color 0.12s ease, box-shadow 0.12s ease, background-color 0.12s ease;
}

.modal-select {
  width: 100%;
  padding: 8px 10px;
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  outline: none;
  font-size: 12.5px;
}

.modal-input:focus,
.modal-select:focus {
  border-color: var(--accent);
  box-shadow: var(--well-focus);
  background-color: var(--surface);
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 2px;
}

.btn-ghost,
.btn-primary {
  padding: 7px 14px;
  border-radius: 8px;
  border: 1px solid var(--border-strong);
  cursor: pointer;
  font-size: 12px;
  font-weight: 600;
  transition: background-color 0.1s ease, box-shadow 0.1s ease, transform 0.08s ease;
}

.btn-ghost {
  background: var(--surface);
  color: var(--text);
  box-shadow: var(--raise-shadow);
}

.btn-ghost:hover {
  background: var(--bg-hover);
}

.btn-ghost:active {
  transform: translateY(1px);
  box-shadow: var(--press-shadow);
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

.fill-btn:focus-visible,
.btn-ghost:focus-visible,
.btn-primary:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
</style>
