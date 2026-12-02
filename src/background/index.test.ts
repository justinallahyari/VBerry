import { beforeEach, describe, expect, it, vi } from 'vitest'

type Listener<T extends (...args: any[]) => any> = T

function makeEvent<T extends (...args: any[]) => any>() {
  const listeners: Listener<T>[] = []
  return {
    addListener: vi.fn((cb: T) => {
      listeners.push(cb)
    }),
    removeListener: vi.fn((cb: T) => {
      const idx = listeners.indexOf(cb)
      if (idx >= 0) listeners.splice(idx, 1)
    }),
    emit: (...args: Parameters<T>) => {
      for (const cb of [...listeners]) cb(...args)
    },
  }
}

function makeMockPort(name: string, opts?: { throwOnPost?: boolean }) {
  const onDisconnect = makeEvent<(port: any) => void>()
  const onMessage = makeEvent<(msg: any, port: any) => void>()
  const port = {
    name,
    disconnect: vi.fn(),
    postMessage: vi.fn(() => {
      if (opts?.throwOnPost) throw new Error('Attempting to use a disconnected port object')
    }),
    onDisconnect,
    onMessage,
  }
  return port
}

async function flushMicrotasks() {
  await new Promise(resolve => setTimeout(resolve, 0))
}

describe('toggle_side_panel background lifecycle', () => {
  let onCommand: ReturnType<typeof makeEvent<(cmd: string, tab?: any) => void>>
  let onConnect: ReturnType<typeof makeEvent<(port: any) => void>>
  let onWinCreated: ReturnType<typeof makeEvent<(win: any) => void>>
  let onFocusChanged: ReturnType<typeof makeEvent<(winId: number) => void>>
  let onWinRemoved: ReturnType<typeof makeEvent<(winId: number) => void>>
  let onTabActivated: ReturnType<typeof makeEvent<(info: { tabId: number; windowId: number }) => void>>
  let onTabCreated: ReturnType<typeof makeEvent<(tab: any) => void>>
  let onTabRemoved: ReturnType<
    typeof makeEvent<(id: number, info: { windowId: number; isWindowClosing: boolean }) => void>
  >
  let onTabUpdated: ReturnType<typeof makeEvent<(id: number, info: any, tab: any) => void>>
  let onStartup: ReturnType<typeof makeEvent<() => void>>
  let onMenuClicked: ReturnType<typeof makeEvent<(info: any, tab?: any) => void>>
  let sidePanelOpen: ReturnType<typeof vi.fn>
  let sidePanelSetOptions: ReturnType<typeof vi.fn>
  let sendMessage: ReturnType<typeof vi.fn>
  let localStore: Record<string, any>
  let sessionStore: Record<string, any>
  let tabsById: Map<number, any>
  let windowsById: Map<number, { id: number; type: string; focused: boolean; tabs?: any[] }>
  let inUserGesture = false

  function emitWithGesture<T extends (...args: any[]) => any>(
    ev: ReturnType<typeof makeEvent<T>>,
    ...args: Parameters<T>
  ) {
    inUserGesture = true
    try {
      ev.emit(...args)
    } finally {
      inUserGesture = false
    }
  }

  async function bootServiceWorker(opts?: {
    lastFocusedWinId?: number | null
    enforceGesture?: boolean
    initialLocal?: Record<string, any>
    initialSession?: Record<string, any>
    initialWindows?: Array<{ id: number; type: string; focused: boolean; tabs?: any[] }>
  }) {
    vi.resetModules()
    onCommand = makeEvent()
    onConnect = makeEvent()
    onWinCreated = makeEvent()
    onFocusChanged = makeEvent()
    onWinRemoved = makeEvent()
    onTabActivated = makeEvent()
    onTabCreated = makeEvent()
    onTabRemoved = makeEvent()
    onTabUpdated = makeEvent()
    onStartup = makeEvent()
    onMenuClicked = makeEvent()
    inUserGesture = false
    localStore = { ...(opts?.initialLocal ?? {}) }
    sessionStore = { ...(opts?.initialSession ?? {}) }
    tabsById = new Map()
    sidePanelOpen = vi.fn(async () => {
      if (opts?.enforceGesture && !inUserGesture) {
        throw new Error('`sidePanel.open()` may only be called in response to a user gesture.')
      }
    })
    sidePanelSetOptions = vi.fn(async () => {})
    sendMessage = vi.fn(async () => {})
    windowsById = new Map(
      (
        opts?.initialWindows ?? [
          { id: 10, type: 'normal', focused: true },
          { id: 20, type: 'normal', focused: false },
          { id: 99, type: 'popup', focused: true },
        ]
      ).map(w => [w.id, w])
    )

    const lastFocusedWinId = opts?.lastFocusedWinId === undefined ? 10 : opts.lastFocusedWinId

    ;(globalThis as any).chrome = {
      runtime: {
        onConnect,
        onMessage: makeEvent(),
        onInstalled: makeEvent(),
        onStartup,
        sendMessage,
        getURL: vi.fn((p: string) => `chrome-extension://test/${p}`),
      },
      sidePanel: {
        open: sidePanelOpen,
        setOptions: sidePanelSetOptions,
        setPanelBehavior: vi.fn(async () => {}),
      },
      windows: {
        WINDOW_ID_NONE: -1,
        WINDOW_ID_CURRENT: -2,
        onCreated: onWinCreated,
        onFocusChanged,
        onRemoved: onWinRemoved,
        get: vi.fn(async (id: number) => {
          const w = windowsById.get(id)
          if (!w) throw new Error(`No window ${id}`)
          return w
        }),
        getCurrent: vi.fn(async () =>
          lastFocusedWinId !== null ? windowsById.get(lastFocusedWinId) : { id: undefined }
        ),
        getLastFocused: vi.fn(async () =>
          lastFocusedWinId !== null ? windowsById.get(lastFocusedWinId) : undefined
        ),
        getAll: vi.fn(async () =>
          [...windowsById.values()].filter(w => w.type === 'normal')
        ),
      },
      tabs: {
        onActivated: onTabActivated,
        onCreated: onTabCreated,
        onRemoved: onTabRemoved,
        onMoved: makeEvent(),
        onAttached: makeEvent(),
        onDetached: makeEvent(),
        onReplaced: makeEvent(),
        onUpdated: onTabUpdated,
        get: vi.fn(async (id: number) => {
          const t = tabsById.get(id)
          if (!t) throw new Error(`No tab ${id}`)
          return t
        }),
        query: vi.fn(async () => []),
      },
      tabGroups: {
        onCreated: makeEvent(),
        onUpdated: makeEvent(),
        onRemoved: makeEvent(),
        query: vi.fn(async () => []),
      },
      storage: {
        local: {
          get: vi.fn(async (key?: string | string[]) => {
            if (!key) return { ...localStore }
            if (typeof key === 'string') return key in localStore ? { [key]: localStore[key] } : {}
            const out: Record<string, any> = {}
            for (const k of key) if (k in localStore) out[k] = localStore[k]
            return out
          }),
          set: vi.fn(async (patch: Record<string, any>) => {
            Object.assign(localStore, patch)
          }),
        },
        session: {
          get: vi.fn(async (key?: string | string[]) => {
            if (!key) return { ...sessionStore }
            if (typeof key === 'string') return key in sessionStore ? { [key]: sessionStore[key] } : {}
            const out: Record<string, any> = {}
            for (const k of key) if (k in sessionStore) out[k] = sessionStore[k]
            return out
          }),
          set: vi.fn(async (patch: Record<string, any>) => {
            Object.assign(sessionStore, patch)
          }),
          remove: vi.fn(async (keys: string | string[]) => {
            for (const k of Array.isArray(keys) ? keys : [keys]) delete sessionStore[k]
          }),
        },
        onChanged: makeEvent(),
      },
      alarms: {
        clear: vi.fn(async () => true),
        create: vi.fn(async () => {}),
        onAlarm: makeEvent(),
      },
      contextMenus: {
        create: vi.fn(),
        removeAll: vi.fn((cb?: () => void) => cb?.()),
        onClicked: onMenuClicked,
      },
      commands: {
        onCommand,
      },
      omnibox: {
        setDefaultSuggestion: vi.fn(),
        onInputChanged: makeEvent(),
        onInputEntered: makeEvent(),
      },
    }

    await import('./index')
  }

  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('closes an open panel via its live port, and opens again after manual port disconnect', async () => {
    await bootServiceWorker()
    await flushMicrotasks()

    const port = makeMockPort('vberry-sidepanel:10')
    onConnect.emit(port)

    // First toggle closes directly via port without calling sidePanel.open
    onCommand.emit('toggle_side_panel', { id: 1, windowId: 10 })
    expect(port.postMessage).toHaveBeenCalledWith({ type: 'vberry:close-panel', windowId: 10 })
    expect(sidePanelOpen).not.toHaveBeenCalled()

    // Re-connect then simulate user manually clicking X (port disconnects)
    const port2 = makeMockPort('vberry-sidepanel:10')
    onConnect.emit(port2)
    port2.onDisconnect.emit(port2)

    // Next toggle opens synchronously with user gesture
    onCommand.emit('toggle_side_panel', { id: 1, windowId: 10 })
    expect(sidePanelOpen).toHaveBeenCalledWith({ windowId: 10 })
  })

  it('closes an already-open panel after cold service worker restart via openedBefore timestamp', async () => {
    await bootServiceWorker({ lastFocusedWinId: null })
    // Simulate cold wakeup: no port is registered yet, lastFocusedWindowId is still -1
    const beforeCmd = Date.now()
    onCommand.emit('toggle_side_panel', { id: 1, windowId: 10 })

    // Synchronously calls sidePanel.open to preserve user gesture in case panel is closed
    expect(sidePanelOpen).toHaveBeenCalledWith({ windowId: 10 })

    await flushMicrotasks()

    // After open() settles, sends close-panel gated by openedBefore so an older open panel closes
    // while a newly opened panel (mountedAt >= openedBefore) stays open
    expect(sendMessage).toHaveBeenCalledTimes(1)
    const msg = sendMessage.mock.calls[0][0]
    expect(msg.type).toBe('vberry:close-panel')
    expect(msg.windowId).toBe(10)
    expect(msg.openedBefore).toBeGreaterThanOrEqual(beforeCmd)
  })

  it('opens synchronously via WINDOW_ID_CURRENT (-2) preserving user gesture when cold service worker receives no tab', async () => {
    await bootServiceWorker({ lastFocusedWinId: null, enforceGesture: true })
    expect(sidePanelSetOptions).toHaveBeenCalledWith({ path: 'sidepanel.html', enabled: true })

    emitWithGesture(onCommand, 'toggle_side_panel', undefined)

    // Must be called synchronously inside the command turn before any await
    expect(sidePanelOpen).toHaveBeenCalledWith({ windowId: -2 })

    await flushMicrotasks()

    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'vberry:close-panel', windowId: 10 })
    )
  })

  it('opens synchronously via WINDOW_ID_CURRENT on action context menu click when cold service worker receives no tab', async () => {
    await bootServiceWorker({ lastFocusedWinId: null, enforceGesture: true })

    emitWithGesture(onMenuClicked, { menuItemId: 'vberry_action_open_sidepanel' }, undefined)
    expect(sidePanelOpen).toHaveBeenCalledWith({ windowId: -2 })
  })

  it('ignores popup focus while immediately targeting newly focused normal windows via tab.windowId', async () => {
    await bootServiceWorker({ lastFocusedWinId: 10, enforceGesture: true })
    await flushMicrotasks()

    // Focusing a popup window must not pollute lastFocusedWindowId, even if tab comes from popup 99
    onFocusChanged.emit(99)
    // Activating a tab in an unfocused normal window must not steal lastFocusedWindowId
    onTabActivated.emit({ tabId: 5, windowId: 20 })
    await flushMicrotasks()

    emitWithGesture(onCommand, 'toggle_side_panel', { id: 9, windowId: 99 })
    expect(sidePanelOpen).toHaveBeenLastCalledWith({ windowId: 10 })

    // Pressing Ctrl+E inside normal window 20 targets window 20 immediately even before onFocusChanged resolves
    emitWithGesture(onCommand, 'toggle_side_panel', { id: 5, windowId: 20 })
    expect(sidePanelOpen).toHaveBeenLastCalledWith({ windowId: 20 })
  })

  it('falls through synchronously to sidePanel.open if a stale port throws on postMessage', async () => {
    await bootServiceWorker()
    await flushMicrotasks()

    const deadPort = makeMockPort('vberry-sidepanel:10', { throwOnPost: true })
    onConnect.emit(deadPort)

    onCommand.emit('toggle_side_panel', { id: 1, windowId: 10 })
    expect(sidePanelOpen).toHaveBeenCalledWith({ windowId: 10 })
  })

  it('auto-nests child tabs in Vivaldi when openerTabId is attached right after tabs.onCreated', async () => {
    await bootServiceWorker()
    tabsById.set(100, { id: 100, windowId: 10, groupId: -1, pinned: false })
    tabsById.set(101, { id: 101, windowId: 10, groupId: -1, pinned: false, openerTabId: 100 })

    // Vivaldi emits tabs.onCreated before populating openerTabId on extension-created tabs
    onTabCreated.emit({ id: 101, windowId: 10, groupId: -1, pinned: false })
    await flushMicrotasks()

    expect(sessionStore.vberry_tree_meta).toEqual({ 101: { parentId: 100 } })
  })

  it('unfolds folded parent when an active child tab is created and reparents children when a tab is pinned', async () => {
    await bootServiceWorker()
    sessionStore.vberry_tree_meta = { 100: { folded: true } }
    sessionStore.vberry_virtual_groups = { 100: 'panel_work' }
    tabsById.set(100, { id: 100, windowId: 10, groupId: -1, pinned: false })

    // Active child tab created under folded parent 100 unfolds 100
    onTabCreated.emit({
      id: 101,
      windowId: 10,
      groupId: -1,
      pinned: false,
      active: true,
      openerTabId: 100,
    })
    await flushMicrotasks()
    expect(sessionStore.vberry_tree_meta).toEqual({ 101: { parentId: 100 } })

    // Pinning parent 100 reparents child 101 to root and clears virtual group on 100
    onTabUpdated.emit(100, { pinned: true }, { id: 100, windowId: 10, pinned: true })
    await flushMicrotasks()
    expect(sessionStore.vberry_tree_meta).toEqual({})
    expect(sessionStore.vberry_virtual_groups[100]).toBeUndefined()
  })

  it('ignores tabs.onRemoved during window close and restores trees when Chrome SessionRestore finishes after onStartup', async () => {
    const persisted = [
      {
        tabs: [
          { url: 'https://parent.example.com', level: 0 },
          { url: 'https://child.example.com', level: 1, parentIdx: 0 },
        ],
      },
    ]

    // Cold startup: Chrome fires onStartup BEFORE restoring any normal window
    await bootServiceWorker({
      initialLocal: { vberry_last_session: persisted },
      initialWindows: [],
      lastFocusedWinId: null,
    })
    onStartup.emit()
    await flushMicrotasks()

    expect(sessionStore.vberry_session_restored).toBe(0)
    expect(sessionStore.vberry_tree_meta).toBeUndefined()

    // Chrome finishes restoring the window & tabs 100ms later
    const restoredTabs = [
      { id: 901, index: 0, windowId: 50, url: 'https://parent.example.com', pinned: false },
      { id: 902, index: 1, windowId: 50, url: 'https://child.example.com', pinned: false },
    ]
    windowsById.set(50, { id: 50, type: 'normal', focused: true, tabs: restoredTabs })
    onWinCreated.emit({ id: 50, type: 'normal', focused: true })
    onTabCreated.emit(restoredTabs[0])
    onTabCreated.emit(restoredTabs[1])

    await new Promise(resolve => setTimeout(resolve, 220))
    expect(sessionStore.vberry_tree_meta).toEqual({ 902: { parentId: 901 } })
    expect(sessionStore.vberry_session_restored).toBe(true)

    // Quitting / closing window fires tabs.onRemoved with isWindowClosing: true — must NOT flatten treeMeta
    onTabRemoved.emit(901, { windowId: 50, isWindowClosing: true })
    await flushMicrotasks()
    expect(sessionStore.vberry_tree_meta).toEqual({ 902: { parentId: 901 } })

    // Closing the last normal window resets sessionRestored so reopening a window can restore again
    windowsById.delete(50)
    onWinRemoved.emit(50)
    await flushMicrotasks()
    expect(sessionStore.vberry_session_restored).toBeUndefined()
    expect(localStore.vberry_last_session).toEqual(persisted)
  })
})
