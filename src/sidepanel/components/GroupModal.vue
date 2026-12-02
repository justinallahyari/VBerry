<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { CHROME_GROUP_COLORS, type ChromeGroupColor } from '@/shared/types'

export interface GroupModalState {
  mode: 'create' | 'edit-native' | 'edit-saved'
  groupId?: number
  savedId?: string
  title: string
  color: ChromeGroupColor
}

const props = defineProps<{
  modal: GroupModalState | null
}>()

const emit = defineEmits<{
  close: []
  submit: []
  'update:title': [value: string]
  'update:color': [value: ChromeGroupColor]
}>()

const dialogRef = ref<HTMLFormElement | null>(null)
const nameInputRef = ref<HTMLInputElement | null>(null)
let previousFocus: HTMLElement | null = null

const LIGHT_SWATCH_COLORS = new Set<ChromeGroupColor>(['yellow'])

watch(
  () => props.modal,
  async (m, prev) => {
    if (m && !prev) {
      previousFocus = document.activeElement as HTMLElement | null
      await nextTick()
      nameInputRef.value?.focus()
      nameInputRef.value?.select()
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
</script>

<template>
  <div v-if="props.modal" class="modal-backdrop" @click.self="emit('close')">
    <form
      ref="dialogRef"
      class="modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="group-modal-title"
      @submit.prevent="emit('submit')"
      @keydown.esc.stop="emit('close')"
      @keydown="onDialogKeyDown"
    >
      <div class="modal-head">
        <div id="group-modal-title" class="modal-title">
          {{ props.modal.mode === 'create' ? 'Create tab group' : 'Edit tab group' }}
        </div>
        <span
          class="preview-pill"
          :style="{ '--pill-color': `var(--grp-${props.modal.color})` }"
        >
          <span class="preview-swatch" aria-hidden="true" />
          <span>{{ props.modal.title.trim() || 'Group name' }}</span>
        </span>
      </div>

      <p class="modal-sub">
        Groups keep related tab trees separated in your sidebar and sync cleanly with your browser.
      </p>

      <label class="field">
        <span class="field-label">Workspace name</span>
        <input
          ref="nameInputRef"
          :value="props.modal.title"
          class="modal-input"
          placeholder="e.g. Research, Sprint, Reading"
          @input="emit('update:title', ($event.target as HTMLInputElement).value)"
        />
      </label>

      <div class="field">
        <span class="field-label">Index color</span>
        <div class="color-picker" role="radiogroup" aria-label="Index color">
          <button
            v-for="c in CHROME_GROUP_COLORS"
            :key="c"
            type="button"
            role="radio"
            class="color-swatch"
            :class="{ selected: props.modal.color === c }"
            :style="{ background: `var(--grp-${c})` }"
            :title="c.charAt(0).toUpperCase() + c.slice(1)"
            :aria-label="c.charAt(0).toUpperCase() + c.slice(1)"
            :aria-checked="props.modal.color === c"
            @click="emit('update:color', c)"
          >
            <svg v-if="props.modal.color === c" viewBox="0 0 12 12" aria-hidden="true">
              <path
                d="m2.5 6.2 2.3 2.3 4.7-5"
                fill="none"
                :stroke="LIGHT_SWATCH_COLORS.has(c) ? '#14161d' : '#ffffff'"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </button>
        </div>
      </div>

      <div class="modal-actions">
        <button type="button" class="btn-ghost" @click="emit('close')">Cancel</button>
        <button type="submit" class="btn-primary">
          {{ props.modal.mode === 'create' ? 'Create group' : 'Save changes' }}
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
  backdrop-filter: blur(3px);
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
  font-family: var(--font-display);
  font-weight: 650;
  font-size: 14px;
  letter-spacing: -0.01em;
}

.preview-pill {
  --pill-color: var(--accent);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 25px;
  padding: 0 9px 0 7px;
  border-radius: var(--r-sm);
  border: 1px solid color-mix(in srgb, var(--pill-color) 70%, var(--border-strong));
  background: var(--surface);
  box-shadow: var(--raise-shadow);
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text);
  max-width: 136px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: border-color var(--dur-fast) var(--ease-snap), box-shadow var(--dur-fast) var(--ease-snap);
}

.preview-swatch {
  width: 3.5px;
  height: 13px;
  border-radius: var(--r-pill);
  background: var(--pill-color);
  flex-shrink: 0;
}

.modal-sub {
  margin: -4px 0 0;
  font-size: 12px;
  color: var(--text-muted);
  line-height: 1.45;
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
  background: var(--bg-subtle);
  box-shadow: var(--well-shadow);
  outline: none;
  font-size: 12.5px;
  transition:
    border-color var(--dur-fast) var(--ease-snap),
    box-shadow var(--dur-fast) var(--ease-snap),
    background-color var(--dur-fast) var(--ease-snap);
}

.modal-input:focus {
  border-color: var(--accent);
  box-shadow: var(--well-focus);
  background: var(--surface);
}

.color-picker {
  display: grid;
  grid-template-columns: repeat(9, minmax(0, 1fr));
  justify-items: center;
  gap: 5px;
  padding: 9px 8px;
  border-radius: 9px;
  background: var(--bg-subtle);
  border: 1px solid var(--border);
  box-shadow: var(--well-shadow);
}

.color-swatch {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 1px solid rgba(0, 0, 0, 0.18);
  padding: 0;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.35), 0 1px 2px rgba(0, 0, 0, 0.18);
  transition: transform var(--dur-instant) var(--ease-snap);
}

@media (max-width: 260px) {
  .color-picker {
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 8px;
  }
}

.color-swatch:hover {
  transform: scale(1.12);
}

.color-swatch svg {
  width: 12px;
  height: 12px;
  filter: drop-shadow(0 1px 1px rgba(0, 0, 0, 0.45));
  animation: vb-check-pop var(--dur-fast) var(--ease-snap);
}

.color-swatch.selected {
  outline: 2px solid var(--text);
  outline-offset: 2px;
  transform: scale(1.06);
}

.color-swatch:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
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
  transition:
    background-color var(--dur-instant) var(--ease-snap),
    box-shadow var(--dur-instant) var(--ease-snap),
    transform var(--dur-instant) var(--ease-snap);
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

.btn-ghost:focus-visible,
.btn-primary:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
</style>
