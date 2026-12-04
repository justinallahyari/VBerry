import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import {
  loadSavedPanels,
  normalizeSettings,
  resolveBarPositions,
  saveSavedPanels,
  STORAGE_KEYS,
} from './storage'
import type { SavedPanel } from './types'

describe('storage serialization safety', () => {
  it('unwraps Vue Proxy arrays into real plain arrays before chrome.storage.local.set', async () => {
    let written: unknown
    ;(globalThis as any).chrome = {
      storage: {
        local: {
          set: vi.fn(async (items: Record<string, unknown>) => {
            written = items[STORAGE_KEYS.savedPanels]
          }),
          get: vi.fn(async () => ({ [STORAGE_KEYS.savedPanels]: written })),
        },
      },
    }

    const reactivePanels = ref<SavedPanel[]>([
      { id: 'p1', title: 'Work', color: 'blue', moveRules: [] },
    ])
    await saveSavedPanels(reactivePanels.value)

    expect(Array.isArray(written)).toBe(true)
    expect(written).not.toBe(reactivePanels.value)
    expect(await loadSavedPanels()).toEqual([
      { id: 'p1', title: 'Work', color: 'blue', moveRules: [] },
    ])
  })

  it('recovers gracefully if chrome.storage previously stored a corrupted plain object', async () => {
    ;(globalThis as any).chrome = {
      storage: {
        local: {
          get: vi.fn(async () => ({
            [STORAGE_KEYS.savedPanels]: {
              0: { id: 'p1', title: 'Work', color: 'blue', moveRules: [] },
            },
          })),
        },
      },
    }

    const panels = await loadSavedPanels()
    expect(Array.isArray(panels)).toBe(true)
    expect(panels).toHaveLength(1)
    expect(panels[0].title).toBe('Work')
  })

  it('resolves combined and separate dock/groups bar positions', () => {
    expect(
      resolveBarPositions({
        combinePanelsAndGroups: false,
        panelButtonsPosition: 'left',
        groupsBarPosition: 'bottom',
      })
    ).toEqual({ dockPos: 'left', groupsPos: 'bottom' })

    expect(
      resolveBarPositions({
        combinePanelsAndGroups: true,
        panelButtonsPosition: 'left',
        groupsBarPosition: 'bottom',
      })
    ).toEqual({ dockPos: 'top', groupsPos: 'top' })

    expect(
      resolveBarPositions({
        combinePanelsAndGroups: true,
        panelButtonsPosition: 'bottom',
        groupsBarPosition: 'top',
      })
    ).toEqual({ dockPos: 'bottom', groupsPos: 'bottom' })
  })

  it('normalizes and clamps tabHeight, tabGap, and noNestedTabGap defaults', () => {
    expect(normalizeSettings({}).tabHeight).toBe(30)
    expect(normalizeSettings({ density: 'compact' }).tabHeight).toBe(24)
    expect(normalizeSettings({ tabHeight: 34 }).tabHeight).toBe(34)
    expect(normalizeSettings({ tabHeight: 12 }).tabHeight).toBe(20)
    expect(normalizeSettings({ tabHeight: 90 }).tabHeight).toBe(48)

    expect(normalizeSettings({}).tabGap).toBe(2)
    expect(normalizeSettings({ tabGap: 0 }).tabGap).toBe(0)
    expect(normalizeSettings({ tabGap: 6 }).tabGap).toBe(6)
    expect(normalizeSettings({ tabGap: -3 }).tabGap).toBe(0)
    expect(normalizeSettings({ tabGap: 25 }).tabGap).toBe(12)

    expect(normalizeSettings({}).noNestedTabGap).toBe(false)
    expect(normalizeSettings({ noNestedTabGap: true }).noNestedTabGap).toBe(true)
  })
})
