import { describe, expect, it, vi } from 'vitest'
import {
  matchAndRebuildSession,
  persistCurrentSession,
  restorePersistedSessionIfNeeded,
  serializeWindowsState,
} from './session-state'
import { STORAGE_KEYS } from './storage'
import type { TabTreeMap } from './types'

function makeTab(
  id: number,
  index: number,
  url: string,
  pinned = false,
  extra: Partial<chrome.tabs.Tab> = {}
): chrome.tabs.Tab {
  return {
    id,
    index,
    windowId: 1,
    active: false,
    pinned,
    highlighted: false,
    incognito: false,
    groupId: -1,
    url,
    title: url,
    ...extra,
  }
}

function setupMockStorage(opts: {
  local?: Record<string, any>
  session?: Record<string, any>
  getWindows: () => Array<{ id: number; tabs: chrome.tabs.Tab[] }>
}) {
  const localStore: Record<string, any> = { ...(opts.local ?? {}) }
  const sessionStore: Record<string, any> = { ...(opts.session ?? {}) }

  const makeArea = (store: Record<string, any>) => ({
    get: vi.fn(async (keys?: string | string[]) => {
      if (!keys) return { ...store }
      if (typeof keys === 'string') return keys in store ? { [keys]: store[keys] } : {}
      const out: Record<string, any> = {}
      for (const k of keys) if (k in store) out[k] = store[k]
      return out
    }),
    set: vi.fn(async (patch: Record<string, any>) => {
      Object.assign(store, patch)
    }),
    remove: vi.fn(async (keys: string | string[]) => {
      for (const k of Array.isArray(keys) ? keys : [keys]) delete store[k]
    }),
  })

  ;(globalThis as any).chrome = {
    windows: {
      getAll: vi.fn(async () => opts.getWindows()),
    },
    storage: {
      local: makeArea(localStore),
      session: makeArea(sessionStore),
    },
  }

  return { localStore, sessionStore }
}

describe('Session Tab Tree Persistence across browser restart', () => {
  it('serializes and restores multi-level tab trees, folded state, and virtual groups with new tab IDs', () => {
    // Session 1 before quitting browser
    const oldTabs = [
      makeTab(10, 0, 'https://pinned.example.com', true),
      makeTab(11, 1, 'https://parent.example.com'),
      makeTab(12, 2, 'https://child-a.example.com'),
      makeTab(13, 3, 'https://grandchild.example.com'),
      makeTab(14, 4, 'https://child-b.example.com'),
      makeTab(15, 5, 'https://work.example.com'),
    ]
    const oldTree: TabTreeMap = {
      11: { folded: true },
      12: { parentId: 11 },
      13: { parentId: 12 },
      14: { parentId: 11 },
    }
    const oldVirtualGroups: Record<number, string> = {
      15: 'panel_work',
    }

    const persisted = serializeWindowsState([{ tabs: oldTabs }], oldTree, oldVirtualGroups)
    expect(persisted).toHaveLength(1)
    expect(persisted[0].tabs.map(t => t.level)).toEqual([0, 0, 1, 2, 1, 0])

    // Session 2 after quitting & reopening Vivaldi (all brand-new tab IDs!)
    const newTabs = [
      makeTab(500, 0, 'https://pinned.example.com', true),
      makeTab(501, 1, 'https://parent.example.com'),
      makeTab(502, 2, 'https://child-a.example.com'),
      makeTab(503, 3, 'https://grandchild.example.com'),
      makeTab(504, 4, 'https://child-b.example.com'),
      makeTab(505, 5, 'https://work.example.com'),
    ]

    const rebuilt = matchAndRebuildSession([{ tabs: newTabs }], persisted)
    expect(rebuilt.treeMeta).toEqual({
      501: { folded: true },
      502: { parentId: 501, folded: undefined },
      503: { parentId: 502, folded: undefined },
      504: { parentId: 501, folded: undefined },
    })
    expect(rebuilt.virtualGroups).toEqual({
      505: 'panel_work',
    })
  })

  it('preserves interleaved parent-child links across browser restart via parentIdx', () => {
    const oldTabs = [
      makeTab(1, 0, 'https://parent.example.com'),
      makeTab(2, 1, 'https://unrelated.example.com'),
      makeTab(3, 2, 'https://child-of-1.example.com'),
    ]
    const persisted = serializeWindowsState([{ tabs: oldTabs }], { 3: { parentId: 1 } }, {})

    const newTabs = [
      makeTab(101, 0, 'https://parent.example.com'),
      makeTab(102, 1, 'https://unrelated.example.com'),
      makeTab(103, 2, 'https://child-of-1.example.com'),
    ]
    const rebuilt = matchAndRebuildSession([{ tabs: newTabs }], persisted)
    expect(rebuilt.treeMeta[103]?.parentId).toBe(101)
  })

  it('matches pendingUrl over about:blank and tolerates hash/scheme/trailing-slash shifts', () => {
    const oldTabs = [
      makeTab(1, 0, 'http://example.com/docs#section-1'),
      makeTab(2, 1, 'https://example.com/child/'),
    ]
    const persisted = serializeWindowsState([{ tabs: oldTabs }], { 2: { parentId: 1 } }, {})

    const newTabs = [
      makeTab(201, 0, 'about:blank', false, { pendingUrl: 'https://example.com/docs#top' }),
      makeTab(202, 1, 'https://example.com/child'),
    ]
    const rebuilt = matchAndRebuildSession([{ tabs: newTabs }], persisted)
    expect(rebuilt.treeMeta[202]?.parentId).toBe(201)
    expect(rebuilt.matchedMetaCount).toBe(1)
  })

  it('waits through Chrome async SessionRestore (empty -> window 1 -> window 2) without clobbering lastSession', async () => {
    const persisted = serializeWindowsState(
      [
        {
          tabs: [
            makeTab(1, 0, 'https://w1-parent.example.com'),
            makeTab(2, 1, 'https://w1-child.example.com'),
          ],
        },
        {
          tabs: [
            makeTab(3, 0, 'https://w2-parent.example.com'),
            makeTab(4, 1, 'https://w2-child.example.com'),
          ],
        },
      ],
      { 2: { parentId: 1 }, 4: { parentId: 3 } },
      {}
    )

    let liveWindows: Array<{ id: number; tabs: chrome.tabs.Tab[] }> = []
    const { localStore, sessionStore } = setupMockStorage({
      local: { [STORAGE_KEYS.lastSession]: persisted },
      getWindows: () => liveWindows,
    })

    // Step 1: Chrome onStartup fires before SessionRestore creates any window
    const r0 = await restorePersistedSessionIfNeeded()
    expect(r0).toEqual({ restored: false, settled: false })
    expect(sessionStore[STORAGE_KEYS.sessionRestored]).toBe(0)

    // A stray persistCurrentSession during startup must NOT overwrite lastSession
    await persistCurrentSession()
    expect(localStore[STORAGE_KEYS.lastSession]).toEqual(persisted)

    // Step 2: Window 1 finishes restoring first
    liveWindows = [
      {
        id: 100,
        tabs: [
          makeTab(501, 0, 'https://w1-parent.example.com'),
          makeTab(502, 1, 'https://w1-child.example.com'),
        ],
      },
    ]
    const r1 = await restorePersistedSessionIfNeeded()
    expect(r1).toEqual({ restored: true, settled: false })
    expect(sessionStore[STORAGE_KEYS.treeMeta]).toEqual({ 502: { parentId: 501 } })
    expect(sessionStore[STORAGE_KEYS.sessionRestored]).toBe(1)

    // Persisting while Window 2 is still restoring must STILL not clobber Window 2 in lastSession
    await persistCurrentSession()
    expect(localStore[STORAGE_KEYS.lastSession]).toEqual(persisted)

    // Step 3: Window 2 finishes restoring -> both windows restored and session settles
    liveWindows = [
      ...liveWindows,
      {
        id: 200,
        tabs: [
          makeTab(601, 0, 'https://w2-parent.example.com'),
          makeTab(602, 1, 'https://w2-child.example.com'),
        ],
      },
    ]
    const r2 = await restorePersistedSessionIfNeeded()
    expect(r2).toEqual({ restored: true, settled: true })
    expect(sessionStore[STORAGE_KEYS.treeMeta]).toEqual({
      502: { parentId: 501 },
      602: { parentId: 601 },
    })
    expect(sessionStore[STORAGE_KEYS.sessionRestored]).toBe(true)
  })

  it('settles cleanly on finalize when a restored tab changed URL and on fresh New Tab starts', async () => {
    const persisted = serializeWindowsState(
      [
        {
          tabs: [
            makeTab(1, 0, 'https://parent.example.com'),
            makeTab(2, 1, 'https://child-kept.example.com'),
            makeTab(3, 2, 'https://child-gone.example.com'),
          ],
        },
      ],
      { 2: { parentId: 1 }, 3: { parentId: 1 } },
      {}
    )

    let liveWindows = [
      {
        id: 100,
        tabs: [
          makeTab(701, 0, 'https://parent.example.com'),
          makeTab(702, 1, 'https://child-kept.example.com'),
        ],
      },
    ]
    const { sessionStore } = setupMockStorage({
      local: { [STORAGE_KEYS.lastSession]: persisted },
      getWindows: () => liveWindows,
    })

    const r1 = await restorePersistedSessionIfNeeded()
    expect(r1).toEqual({ restored: true, settled: false })
    expect(sessionStore[STORAGE_KEYS.treeMeta]).toEqual({ 702: { parentId: 701 } })

    const rFinal = await restorePersistedSessionIfNeeded({ finalize: true })
    expect(rFinal).toEqual({ restored: false, settled: true })
    expect(sessionStore[STORAGE_KEYS.sessionRestored]).toBe(true)
  })
})
