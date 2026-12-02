import { describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent } from 'vue'
import { DEFAULT_SETTINGS, type ActiveView, type Settings } from '@/shared/types'
import { STORAGE_KEYS } from '@/shared/storage'
import {
  pickActiveTabIdFromList,
  resolvePopupInitialView,
  useChromeWindow,
} from './useChromeWindow'

function makeSettings(patch: Partial<Settings> = {}): Settings {
  return { ...DEFAULT_SETTINGS, ...patch }
}

function makeTab(id: number, index: number, opts: Partial<chrome.tabs.Tab> = {}): chrome.tabs.Tab {
  return {
    id,
    index,
    windowId: 10,
    active: false,
    pinned: false,
    highlighted: false,
    incognito: false,
    groupId: -1,
    title: `Tab ${id}`,
    url: `https://example.com/${id}`,
    ...opts,
  }
}

function makeEvent<T extends (...args: any[]) => any>() {
  const listeners: T[] = []
  return {
    addListener: vi.fn((cb: T) => {
      listeners.push(cb)
    }),
    removeListener: vi.fn((cb: T) => {
      const i = listeners.indexOf(cb)
      if (i >= 0) listeners.splice(i, 1)
    }),
    emit: (...args: Parameters<T>) => {
      for (const cb of [...listeners]) cb(...args)
    },
  }
}

async function flush() {
  await new Promise(resolve => setTimeout(resolve, 60))
}

describe('resolvePopupInitialView', () => {
  const activeGroup: ActiveView = { kind: 'group', groupId: 7 }

  it('opens Unified Search by default when enabled', () => {
    expect(resolvePopupInitialView(makeSettings(), activeGroup)).toEqual({ kind: 'search' })
  })

  it('falls back to active tab view when Unified Search is disabled', () => {
    expect(
      resolvePopupInitialView(
        makeSettings({ popupDefaultView: 'search', unifiedSearch: false }),
        activeGroup
      )
    ).toEqual(activeGroup)
  })

  it('opens active tab view when set to tabs', () => {
    expect(resolvePopupInitialView(makeSettings({ popupDefaultView: 'tabs' }), activeGroup)).toEqual(
      activeGroup
    )
  })

  it('opens Bookmarks, History, or Snapshots when selected and enabled', () => {
    expect(
      resolvePopupInitialView(makeSettings({ popupDefaultView: 'bookmarks' }), activeGroup)
    ).toEqual({ kind: 'bookmarks' })
    expect(
      resolvePopupInitialView(makeSettings({ popupDefaultView: 'history' }), activeGroup)
    ).toEqual({ kind: 'history' })
    expect(
      resolvePopupInitialView(makeSettings({ popupDefaultView: 'snapshots' }), activeGroup)
    ).toEqual({ kind: 'snapshots' })
  })

  it('falls back to active tab view when chosen utility panel is hidden', () => {
    expect(
      resolvePopupInitialView(
        makeSettings({ popupDefaultView: 'bookmarks', showBookmarksPanel: false }),
        activeGroup
      )
    ).toEqual(activeGroup)
    expect(
      resolvePopupInitialView(
        makeSettings({ popupDefaultView: 'history', showHistoryPanel: false }),
        activeGroup
      )
    ).toEqual(activeGroup)
    expect(
      resolvePopupInitialView(
        makeSettings({ popupDefaultView: 'snapshots', showSnapshotsPanel: false }),
        activeGroup
      )
    ).toEqual(activeGroup)
  })
})

describe('pickActiveTabIdFromList', () => {
  it('prefers authoritative tab.active when present', () => {
    const tabs = [makeTab(1, 0), makeTab(2, 1, { active: true }), makeTab(3, 2)]
    expect(pickActiveTabIdFromList(tabs, 1)).toEqual({ id: 2, authoritative: true })
  })

  it('preserves currentActiveId when Vivaldi omits active flags in unfocused windows', () => {
    const tabs = [
      makeTab(1, 0, { lastAccessed: 900 }),
      makeTab(2, 1, { lastAccessed: 500 }),
      makeTab(3, 2, { highlighted: true, lastAccessed: 100 }),
    ]
    expect(pickActiveTabIdFromList(tabs, 2)).toEqual({ id: 2, authoritative: false })
  })

  it('falls back to highlighted then lastAccessed when currentActiveId was removed', () => {
    const tabs = [
      makeTab(1, 0, { lastAccessed: 200 }),
      makeTab(2, 1, { lastAccessed: 500 }),
      makeTab(3, 2, { highlighted: true, lastAccessed: 100 }),
    ]
    expect(pickActiveTabIdFromList(tabs, 2, new Set([2]))).toEqual({
      id: 3,
      authoritative: false,
    })

    const noHighlight = [
      makeTab(1, 0, { lastAccessed: 200 }),
      makeTab(4, 1, { lastAccessed: 900 }),
    ]
    expect(pickActiveTabIdFromList(noHighlight, 2, new Set([2]))).toEqual({
      id: 4,
      authoritative: false,
    })
  })
})

describe('useChromeWindow active tab & tree synchronization', () => {
  it('tracks activeTabId across activation, folded ancestor unfold, tab replacement, and updates', async () => {
    const onCreated = makeEvent<(tab: chrome.tabs.Tab) => void>()
    const onUpdated = makeEvent<(id: number, info: Partial<chrome.tabs.Tab>, tab: chrome.tabs.Tab) => void>()
    const onRemoved = makeEvent<(id: number, info: { windowId: number; isWindowClosing: boolean }) => void>()
    const onReplaced = makeEvent<(added: number, removed: number) => void>()
    const onMoved = makeEvent<(id: number, info: { windowId: number; fromIndex: number; toIndex: number }) => void>()
    const onAttached = makeEvent<(id: number, info: { newWindowId: number; newPosition: number }) => void>()
    const onDetached = makeEvent<(id: number, info: { oldWindowId: number; oldPosition: number }) => void>()
    const onActivated = makeEvent<(info: { tabId: number; windowId: number }) => void>()
    const onHighlighted = makeEvent<(info: { tabIds: number[]; windowId: number }) => void>()
    const onStorageChanged = makeEvent<(changes: Record<string, chrome.storage.StorageChange>, area: string) => void>()

    let liveTabs = [
      makeTab(1, 0, { active: true }),
      makeTab(2, 1),
      makeTab(3, 2),
    ]
    const sessionStore: Record<string, any> = {
      [STORAGE_KEYS.sessionRestored]: true,
      [STORAGE_KEYS.treeMeta]: { 1: { folded: true }, 2: { parentId: 1 } },
    }

    ;(globalThis as any).chrome = {
      runtime: {
        onMessage: makeEvent(),
        connect: vi.fn(() => ({
          name: 'vberry-sidepanel:10',
          disconnect: vi.fn(),
          postMessage: vi.fn(),
          onMessage: makeEvent(),
          onDisconnect: makeEvent(),
        })),
      },
      windows: {
        getCurrent: vi.fn(async () => ({ id: 10, type: 'normal', focused: true })),
        get: vi.fn(async () => ({ id: 10, type: 'normal', focused: true, tabs: liveTabs })),
        getAll: vi.fn(async () => [{ id: 10, type: 'normal', focused: true, tabs: liveTabs }]),
        onFocusChanged: makeEvent(),
      },
      tabs: {
        query: vi.fn(async () => liveTabs.map(t => ({ ...t }))),
        onCreated,
        onUpdated,
        onRemoved,
        onReplaced,
        onMoved,
        onAttached,
        onDetached,
        onActivated,
        onHighlighted,
      },
      tabGroups: {
        query: vi.fn(async () => []),
        onCreated: makeEvent(),
        onUpdated: makeEvent(),
        onRemoved: makeEvent(),
        onMoved: makeEvent(),
      },
      storage: {
        local: {
          get: vi.fn(async () => ({})),
          set: vi.fn(async () => {}),
        },
        session: {
          get: vi.fn(async (keys?: string | string[]) => {
            if (!keys) return { ...sessionStore }
            if (typeof keys === 'string') return { [keys]: sessionStore[keys] }
            const out: Record<string, any> = {}
            for (const k of keys) out[k] = sessionStore[k]
            return out
          }),
          set: vi.fn(async (patch: Record<string, any>) => {
            Object.assign(sessionStore, patch)
          }),
        },
        onChanged: onStorageChanged,
      },
    }

    const onTabActivatedReset = vi.fn()
    const onTabRemovedCleanup = vi.fn()
    let api!: ReturnType<typeof useChromeWindow>
    const Host = defineComponent({
      setup() {
        api = useChromeWindow({
          mode: 'sidepanel',
          onTabActivatedReset,
          onTabRemovedCleanup,
        })
        return () => null
      },
    })
    const root = document.createElement('div')
    const app = createApp(Host)
    app.mount(root)
    await flush()

    expect(api.activeTabId.value).toBe(1)
    expect(api.tabs.value.find(t => t.id === 1)?.active).toBe(true)

    // Activating hidden child tab 2 highlights tab 2 immediately AND unfolds parent 1
    liveTabs = liveTabs.map(t => ({ ...t, active: t.id === 2 }))
    onActivated.emit({ tabId: 2, windowId: 10 })
    expect(api.activeTabId.value).toBe(2)
    expect(api.tabs.value.find(t => t.id === 2)?.active).toBe(true)
    expect(api.treeMeta.value[1]?.folded).toBeFalsy()

    // Discarding/replacing active tab 2 -> 202 keeps activeTabId locked onto 202
    liveTabs = liveTabs.map(t => (t.id === 2 ? { ...t, id: 202, active: true } : t))
    onReplaced.emit(202, 2)
    expect(api.activeTabId.value).toBe(202)
    expect(api.tabs.value.find(t => t.id === 202)?.active).toBe(true)

    // Closing active tab 202 removes it, switches active highlight to surviving tab 3,
    // and must NOT wipe remaining multi-selection when Chrome fires onActivated for tab 3
    onTabActivatedReset.mockClear()
    liveTabs = [makeTab(1, 0), makeTab(3, 1, { active: true })]
    onRemoved.emit(202, { windowId: 10, isWindowClosing: false })
    onActivated.emit({ tabId: 3, windowId: 10 })
    await flush()
    expect(onTabRemovedCleanup).toHaveBeenCalledWith(202)
    expect(onTabActivatedReset).not.toHaveBeenCalled()
    expect(api.activeTabId.value).toBe(3)
    expect(api.tabs.value.find(t => t.id === 3)?.active).toBe(true)

    app.unmount()
  })
})
