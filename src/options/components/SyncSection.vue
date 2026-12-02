<script setup lang="ts">
import { computed } from 'vue'
import type { SyncConfig, SyncStateMeta } from '@/shared/types'
import { isVivaldi } from '@/shared/env'
import { SYNC_QUOTA_BYTES } from '@/shared/sync'
import { formatRelativeDateTime } from '@/shared/format'

const props = defineProps<{
  syncConfig: SyncConfig
  syncMeta: SyncStateMeta
  syncingNow: boolean
  vivaldiDetected: boolean
}>()

const emit = defineEmits<{
  syncNow: [silent: boolean]
  updateToggle: [key: keyof SyncConfig, value: boolean]
}>()

const syncAccountName = computed(() =>
  props.vivaldiDetected ? 'Vivaldi Account' : 'Google Account'
)

const syncQuotaPercent = computed(() =>
  Math.min(100, Math.round((props.syncMeta.bytesInUse / SYNC_QUOTA_BYTES) * 100))
)

function formatSyncBytes(bytes: number): string {
  if (bytes <= 0) return '0 KB'
  const kb = bytes / 1024
  return kb < 10 ? `${kb.toFixed(1)} KB` : `${Math.round(kb)} KB`
}

function formatSyncTimestamp(ts: number | null): string {
  return ts ? formatRelativeDateTime(ts) : 'Not synced yet'
}

async function openBrowserSyncSettings() {
  const url = (await isVivaldi()) ? 'vivaldi://settings/sync/' : 'chrome://settings/syncSetup'
  await chrome.tabs.create({ url, active: true }).catch(() => {})
}
</script>

<template>
  <section id="sec-sync" class="section-block">
    <div class="section-head">
      <div>
        <h2>Account sync</h2>
        <p class="hint">
          Keep preferences, saved groups, and snapshots synced across your computers through your
          {{ syncAccountName }}.
        </p>
      </div>
      <div class="row-actions">
        <button type="button" class="btn-secondary" @click="openBrowserSyncSettings">
          {{ vivaldiDetected ? 'Open Vivaldi Sync' : 'Open Chrome Sync' }}
        </button>
        <button
          type="button"
          class="btn-primary"
          :disabled="!syncConfig.enabled || syncingNow"
          @click="emit('syncNow', false)"
        >
          {{ syncingNow ? 'Syncing…' : 'Sync now' }}
        </button>
      </div>
    </div>

    <div class="surface-panel">
      <div class="sync-status-bar">
        <div class="sync-status-main">
          <div class="sync-headline">
            <span
              class="sync-state-dot"
              :class="{
                paused: !syncConfig.enabled,
                err: syncConfig.enabled && Boolean(syncMeta.lastError),
              }"
            />
            <span class="sync-headline-text">
              <template v-if="!syncConfig.enabled">Sync paused on this device</template>
              <template v-else-if="syncMeta.lastError">Sync needs attention</template>
              <template v-else>Active via {{ syncAccountName }}</template>
            </span>
          </div>
          <div class="sync-subline">
            <span class="sync-chip">Last synced: {{ formatSyncTimestamp(syncMeta.lastSyncedAt) }}</span>
            <template v-if="syncConfig.enabled && syncConfig.syncSnapshots">
              <span v-if="syncMeta.syncedSnapshotCount < syncMeta.totalSnapshotCount" class="sync-chip">
                Newest {{ syncMeta.syncedSnapshotCount }} of
                {{ syncMeta.totalSnapshotCount }} snapshots synced (all
                {{ syncMeta.totalSnapshotCount }} kept locally)
              </span>
              <span v-else class="sync-chip">
                {{ syncMeta.syncedSnapshotCount }}
                {{ syncMeta.syncedSnapshotCount === 1 ? 'snapshot' : 'snapshots' }} synced
              </span>
            </template>
          </div>
          <div v-if="syncConfig.enabled && syncMeta.lastError" class="warn-inline">
            {{ syncMeta.lastError }}
          </div>
        </div>

        <div class="sync-meter-wrap" aria-label="Browser sync storage usage">
          <div class="sync-meter-nums">
            <strong>{{ formatSyncBytes(syncMeta.bytesInUse) }}</strong>
            <span>/ 100 KB</span>
          </div>
          <div
            class="sync-meter-track"
            role="progressbar"
            aria-label="Browser sync storage usage"
            :aria-valuenow="syncQuotaPercent"
            aria-valuemin="0"
            aria-valuemax="100"
          >
            <span
              class="sync-meter-fill"
              :class="{ high: syncQuotaPercent >= 90 }"
              :style="{ width: `${Math.max(syncMeta.bytesInUse > 0 ? 2 : 0, syncQuotaPercent)}%` }"
            />
          </div>
        </div>
      </div>

      <label class="setting-row check-row">
        <div>
          <div class="label">Sync across signed-in devices</div>
          <div class="desc">
            Automatically push and pull updates in the background through your browser's native
            encrypted sync.
          </div>
        </div>
        <input
          type="checkbox"
          class="vb-switch"
          :checked="syncConfig.enabled"
          @change="emit('updateToggle', 'enabled', ($event.target as HTMLInputElement).checked)"
        />
      </label>

      <label class="setting-row check-row" :class="{ 'muted-row': !syncConfig.enabled }">
        <div>
          <div class="label">Sync preferences &amp; saved groups</div>
          <div class="desc">
            Themes and custom palettes, layout sizes, Quick Search options, URL auto-sorting rules,
            and custom CSS.
          </div>
        </div>
        <input
          type="checkbox"
          class="vb-switch"
          :disabled="!syncConfig.enabled"
          :checked="syncConfig.syncSettings"
          @change="emit('updateToggle', 'syncSettings', ($event.target as HTMLInputElement).checked)"
        />
      </label>

      <label class="setting-row check-row" :class="{ 'muted-row': !syncConfig.enabled }">
        <div>
          <div class="label">Sync tab snapshots</div>
          <div class="desc">
            Compresses and merges snapshots across devices without overwriting snapshots saved on
            other machines.
          </div>
        </div>
        <input
          type="checkbox"
          class="vb-switch"
          :disabled="!syncConfig.enabled"
          :checked="syncConfig.syncSnapshots"
          @change="
            emit('updateToggle', 'syncSnapshots', ($event.target as HTMLInputElement).checked)
          "
        />
      </label>
    </div>

    <p class="tip-line">
      <template v-if="vivaldiDetected">
        Sign in to your <strong>Vivaldi Account</strong> in <code>Vivaldi Settings → Sync</code> and
        ensure <strong>Extensions</strong> is checked so Vivaldi end-to-end encrypts and syncs
        VBerry data across your devices.
      </template>
      <template v-else>
        Sign in to your <strong>Google Account</strong> in
        <code>Chrome Settings → Sync and Google services</code> and ensure
        <strong>Extensions</strong> (or <strong>Sync everything</strong>) is turned on.
      </template>
    </p>
  </section>
</template>

<style scoped>
.sync-status-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 16px 0 15px;
  flex-wrap: wrap;
}

.sync-status-main {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 220px;
  flex: 1;
}

.sync-headline {
  display: flex;
  align-items: center;
  gap: 9px;
}

.sync-state-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--success);
  border: 1.5px solid color-mix(in srgb, var(--success) 45%, var(--surface));
  flex-shrink: 0;
}

.sync-state-dot.paused {
  background: var(--text-muted);
  border-color: var(--border-strong);
}

.sync-state-dot.err {
  background: var(--danger);
  border-color: color-mix(in srgb, var(--danger) 45%, var(--surface));
}

.sync-headline-text {
  font-weight: 650;
  font-size: 14px;
}

.sync-subline {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 11.5px;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

.sync-chip {
  padding: 2px 8px;
  border-radius: 6px;
  background: var(--bg-subtle);
  border: 1px solid var(--border);
  box-shadow: var(--well-shadow);
}

.sync-meter-wrap {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
  min-width: 152px;
}

.sync-meter-nums {
  display: flex;
  align-items: baseline;
  gap: 4px;
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

.sync-meter-nums strong {
  color: var(--text);
  font-weight: 600;
}

.sync-meter-track {
  width: 152px;
  height: 8px;
  border-radius: 99px;
  background: var(--bg-subtle);
  border: 1px solid var(--border);
  box-shadow: var(--well-shadow);
  overflow: hidden;
  padding: 1px;
}

.sync-meter-fill {
  display: block;
  height: 100%;
  border-radius: 99px;
  background: var(--accent);
  transition: width 0.2s ease;
}

.sync-meter-fill.high {
  background: var(--danger);
}

.muted-row {
  opacity: 0.55;
}
</style>
