<script setup lang="ts">
import { computed } from 'vue'
import {
  DEFAULT_SETTINGS,
  type BarEdgePosition,
  type GroupsBarPosition,
  type PanelButtonsPosition,
  type SearchBarPosition,
  type Settings,
} from '@/shared/types'

const props = defineProps<{
  settings: Settings
}>()

const emit = defineEmits<{
  updateSetting: [key: keyof Settings, value: Settings[keyof Settings]]
  updateSettingsBatch: [patch: Partial<Settings>]
}>()

const EDGE_POSITIONS: ReadonlyArray<{ value: BarEdgePosition; label: string }> = [
  { value: 'top', label: 'Top' },
  { value: 'bottom', label: 'Bottom' },
  { value: 'left', label: 'Left' },
  { value: 'right', label: 'Right' },
]

const SEARCH_POSITIONS: ReadonlyArray<{ value: SearchBarPosition; label: string }> = [
  { value: 'top', label: 'Top' },
  { value: 'bottom', label: 'Bottom' },
]

const effectiveDockPos = computed<PanelButtonsPosition>(() => {
  const pos = props.settings.panelButtonsPosition
  if (props.settings.combinePanelsAndGroups && (pos === 'left' || pos === 'right')) {
    return 'top'
  }
  return pos
})

const effectiveGroupsPos = computed<GroupsBarPosition>(() => {
  if (props.settings.combinePanelsAndGroups) {
    return effectiveDockPos.value
  }
  return props.settings.groupsBarPosition
})

const isDockSide = computed(
  () =>
    !props.settings.combinePanelsAndGroups &&
    (effectiveDockPos.value === 'left' || effectiveDockPos.value === 'right')
)

const isGroupsSide = computed(
  () =>
    !props.settings.combinePanelsAndGroups &&
    (effectiveGroupsPos.value === 'left' || effectiveGroupsPos.value === 'right')
)

const hasCustomLayout = computed(
  () =>
    props.settings.combinePanelsAndGroups !== DEFAULT_SETTINGS.combinePanelsAndGroups ||
    props.settings.panelButtonsPosition !== DEFAULT_SETTINGS.panelButtonsPosition ||
    props.settings.groupsBarPosition !== DEFAULT_SETTINGS.groupsBarPosition ||
    props.settings.searchBarPosition !== DEFAULT_SETTINGS.searchBarPosition ||
    props.settings.panelBarSize !== DEFAULT_SETTINGS.panelBarSize ||
    props.settings.groupsBarSize !== DEFAULT_SETTINGS.groupsBarSize ||
    props.settings.searchBarSize !== DEFAULT_SETTINGS.searchBarSize ||
    props.settings.density !== DEFAULT_SETTINGS.density ||
    props.settings.hideUnifiedSearchInSidePanel !== DEFAULT_SETTINGS.hideUnifiedSearchInSidePanel
)

function onToggleCombine(checked: boolean) {
  if (
    checked &&
    (props.settings.panelButtonsPosition === 'left' ||
      props.settings.panelButtonsPosition === 'right')
  ) {
    emit('updateSettingsBatch', {
      combinePanelsAndGroups: true,
      panelButtonsPosition: 'top',
    })
    return
  }
  emit('updateSetting', 'combinePanelsAndGroups', checked)
}

function onSelectDockPos(pos: PanelButtonsPosition) {
  if ((pos === 'left' || pos === 'right') && props.settings.combinePanelsAndGroups) {
    emit('updateSettingsBatch', {
      panelButtonsPosition: pos,
      combinePanelsAndGroups: false,
    })
    return
  }
  emit('updateSetting', 'panelButtonsPosition', pos)
}

function onSelectGroupsPos(pos: GroupsBarPosition) {
  const nextIsSide = pos === 'left' || pos === 'right'
  const curSize = props.settings.groupsBarSize
  if (!nextIsSide && curSize > 64) {
    emit('updateSettingsBatch', {
      groupsBarPosition: pos,
      groupsBarSize: Math.min(64, Math.max(30, DEFAULT_SETTINGS.groupsBarSize)),
    })
    return
  }
  if (nextIsSide && curSize < 38) {
    emit('updateSettingsBatch', {
      groupsBarPosition: pos,
      groupsBarSize: 44,
    })
    return
  }
  emit('updateSetting', 'groupsBarPosition', pos)
}

function resetLayout() {
  emit('updateSettingsBatch', {
    combinePanelsAndGroups: DEFAULT_SETTINGS.combinePanelsAndGroups,
    panelButtonsPosition: DEFAULT_SETTINGS.panelButtonsPosition,
    groupsBarPosition: DEFAULT_SETTINGS.groupsBarPosition,
    searchBarPosition: DEFAULT_SETTINGS.searchBarPosition,
    panelBarSize: DEFAULT_SETTINGS.panelBarSize,
    groupsBarSize: DEFAULT_SETTINGS.groupsBarSize,
    searchBarSize: DEFAULT_SETTINGS.searchBarSize,
    density: DEFAULT_SETTINGS.density,
    hideUnifiedSearchInSidePanel: DEFAULT_SETTINGS.hideUnifiedSearchInSidePanel,
  })
}
</script>

<template>
  <section id="sec-layout" class="section-block">
    <div class="section-head">
      <div>
        <h2>Layout</h2>
        <p class="hint">
          Arrange where tab groups, panel buttons, and the search bar live in the side panel, and
          tune bar sizing and row spacing.
        </p>
      </div>
      <button v-if="hasCustomLayout" type="button" class="btn-secondary" @click="resetLayout">
        Reset layout
      </button>
    </div>

    <div class="surface-panel">
      <label class="setting-row check-row">
        <div>
          <div class="label">Combine panel buttons and tab groups</div>
          <div class="desc">
            Place panel buttons and tab group pills together on the same top or bottom bar.
          </div>
        </div>
        <input
          type="checkbox"
          class="vb-switch"
          :checked="settings.combinePanelsAndGroups"
          @change="onToggleCombine(($event.target as HTMLInputElement).checked)"
        />
      </label>

      <div class="setting-row">
        <div>
          <div class="label">Panel buttons position</div>
          <div class="desc">
            Move Search, Bookmarks, History, Snapshots, and Settings to the top, bottom, or either
            side rail.
          </div>
        </div>
        <div class="seg-group" role="radiogroup" aria-label="Panel buttons position">
          <button
            v-for="opt in EDGE_POSITIONS"
            :key="opt.value"
            type="button"
            class="seg-btn"
            :class="{ active: effectiveDockPos === opt.value }"
            @click="onSelectDockPos(opt.value)"
          >
            {{ opt.label }}
          </button>
        </div>
      </div>

      <div v-if="!settings.combinePanelsAndGroups" class="setting-row">
        <div>
          <div class="label">Tab groups bar position</div>
          <div class="desc">
            Place your workspace group tabs at the top, bottom, or along either side rail.
          </div>
        </div>
        <div class="seg-group" role="radiogroup" aria-label="Tab groups bar position">
          <button
            v-for="opt in EDGE_POSITIONS"
            :key="opt.value"
            type="button"
            class="seg-btn"
            :class="{ active: settings.groupsBarPosition === opt.value }"
            @click="onSelectGroupsPos(opt.value)"
          >
            {{ opt.label }}
          </button>
        </div>
      </div>

      <div class="setting-row">
        <div>
          <div class="label">Search bar position</div>
          <div class="desc">Keep the filter bar near the top or dock it at the bottom.</div>
        </div>
        <div class="seg-group" role="radiogroup" aria-label="Search bar position">
          <button
            v-for="opt in SEARCH_POSITIONS"
            :key="opt.value"
            type="button"
            class="seg-btn"
            :class="{ active: settings.searchBarPosition === opt.value }"
            @click="emit('updateSetting', 'searchBarPosition', opt.value)"
          >
            {{ opt.label }}
          </button>
        </div>
      </div>

      <!-- Bar Height / Width Controls -->
      <div v-if="settings.combinePanelsAndGroups" class="setting-row">
        <div>
          <div class="label">Combined bar height</div>
          <div class="desc">Adjust the height of the combined tab groups and panel buttons bar.</div>
        </div>
        <div class="range-wrap">
          <input
            type="range"
            min="32"
            max="64"
            step="1"
            :value="settings.panelBarSize"
            @input="
              emit('updateSetting', 'panelBarSize', Number(($event.target as HTMLInputElement).value))
            "
          />
          <span class="range-val">{{ settings.panelBarSize }}px</span>
        </div>
      </div>

      <template v-else>
        <div class="setting-row">
          <div>
            <div class="label">
              {{ isDockSide ? 'Panel buttons bar width' : 'Panel buttons bar height' }}
            </div>
            <div class="desc">
              {{
                isDockSide
                  ? 'Adjust the width of the side panel buttons rail.'
                  : 'Adjust the height of the panel buttons bar.'
              }}
            </div>
          </div>
          <div class="range-wrap">
            <input
              type="range"
              min="32"
              max="72"
              step="1"
              :value="settings.panelBarSize"
              @input="
                emit(
                  'updateSetting',
                  'panelBarSize',
                  Number(($event.target as HTMLInputElement).value)
                )
              "
            />
            <span class="range-val">{{ settings.panelBarSize }}px</span>
          </div>
        </div>

        <div class="setting-row">
          <div>
            <div class="label">
              {{ isGroupsSide ? 'Tab groups bar width' : 'Tab groups bar height' }}
            </div>
            <div class="desc">
              {{
                isGroupsSide
                  ? 'Adjust the width of the side tab groups rail (wider shows full group names).'
                  : 'Adjust the height of the tab groups bar.'
              }}
            </div>
          </div>
          <div class="range-wrap">
            <input
              type="range"
              :min="isGroupsSide ? 38 : 30"
              :max="isGroupsSide ? 140 : 64"
              step="1"
              :value="settings.groupsBarSize"
              @input="
                emit(
                  'updateSetting',
                  'groupsBarSize',
                  Number(($event.target as HTMLInputElement).value)
                )
              "
            />
            <span class="range-val">{{ settings.groupsBarSize }}px</span>
          </div>
        </div>
      </template>

      <div class="setting-row">
        <div>
          <div class="label">Search bar height</div>
          <div class="desc">Adjust the height of the tab filter and search bar.</div>
        </div>
        <div class="range-wrap">
          <input
            type="range"
            min="30"
            max="64"
            step="1"
            :value="settings.searchBarSize"
            @input="
              emit(
                'updateSetting',
                'searchBarSize',
                Number(($event.target as HTMLInputElement).value)
              )
            "
          />
          <span class="range-val">{{ settings.searchBarSize }}px</span>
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

      <label class="setting-row check-row">
        <div>
          <div class="label">Hide Unified Search button</div>
          <div class="desc">
            Hide the Unified Search button from the side panel while keeping it available in Quick
            Search.
          </div>
        </div>
        <input
          type="checkbox"
          class="vb-switch"
          :checked="settings.hideUnifiedSearchInSidePanel"
          @change="
            emit(
              'updateSetting',
              'hideUnifiedSearchInSidePanel',
              ($event.target as HTMLInputElement).checked
            )
          "
        />
      </label>
    </div>
  </section>
</template>

<style scoped>
.range-wrap {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.range-wrap input[type='range'] {
  width: 146px;
}

.range-val {
  min-width: 38px;
  text-align: right;
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--text-muted);
}
</style>
