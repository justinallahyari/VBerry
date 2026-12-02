import { describe, expect, it, vi } from 'vitest'
import { computed, ref } from 'vue'
import { DEFAULT_SETTINGS, type ActiveView, type SavedPanel, type TabTreeMap } from '@/shared/types'
import { buildTabTree } from '@/shared/tree'
import { useTabActions } from './useTabActions'
import type { GroupMenuState, TabMenuState } from '../components/SidePanelMenus.vue'

function makeTab(id: number, index: number, opts: Partial<chrome.tabs.Tab> = {}): chrome.tabs.Tab {
  return {
    id,
    index,
    windowId: 1,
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

function createHarness(
  initialTabs: chrome.tabs.Tab[],
  initialMeta: TabTreeMap = {},
  extraWindows: Array<{ id: number; incognito?: boolean; tabs: chrome.tabs.Tab[] }> = []
) {
  let chromeTabs = initialTabs.map(t => ({ ...t }))
  const otherWinTabs = new Map<number, chrome.tabs.Tab[]>(
    extraWindows.map(w => [w.id, w.tabs.map(t => ({ ...t, windowId: w.id }))])
  )
  const otherWinMeta = new Map<number, { incognito: boolean }>(
    extraWindows.map(w => [w.id, { incognito: Boolean(w.incognito) }])
  )
  const tabs = ref<chrome.tabs.Tab[]>(chromeTabs.map(t => ({ ...t })))
  const treeMeta = ref<TabTreeMap>({ ...initialMeta })
  const activeTabId = ref<number | null>(chromeTabs.find(t => t.active)?.id ?? chromeTabs[0]?.id ?? null)
  const selectedIds = ref<Set<number>>(new Set())
  const lastClickedId = ref<number | null>(null)
  const searchQuery = ref('')
  const searchCursor = ref(-1)
  const dragOverPanelKey = ref<string | null>(null)
  const tabMenu = ref<TabMenuState | null>(null)
  const groupMenu = ref<GroupMenuState | null>(null)

  const syncIndices = (list: chrome.tabs.Tab[] = chromeTabs) => {
    list.forEach((t, i) => {
      t.index = i
    })
  }

  const removeMock = vi.fn(async (ids: number | number[]) => {
    const arr = Array.isArray(ids) ? ids : [ids]
    const rm = new Set(arr)
    chromeTabs = chromeTabs.filter(t => t.id === undefined || !rm.has(t.id))
    syncIndices()
  })

  // Simulate Chromium's single-tab MoveWebContentsAt(from, to) including cross-window moves
  const moveMock = vi.fn(
    async (tabId: number | number[], props: { windowId?: number; index: number }) => {
      if (Array.isArray(tabId)) throw new Error('Expected sequential single-tab chrome.tabs.move')
      const getList = (winId: number) => (winId === 1 ? chromeTabs : otherWinTabs.get(winId))
      let sourceWinId = 1
      let from = chromeTabs.findIndex(t => t.id === tabId)
      if (from === -1) {
        for (const [wid, list] of otherWinTabs.entries()) {
          const idx = list.findIndex(t => t.id === tabId)
          if (idx !== -1) {
            sourceWinId = wid
            from = idx
            break
          }
        }
      }
      if (from === -1) return []
      const srcList = getList(sourceWinId)!
      const [moved] = srcList.splice(from, 1)
      syncIndices(srcList)

      const destWinId = props.windowId ?? sourceWinId
      const destList = getList(destWinId)
      if (!destList) return moved
      moved.windowId = destWinId
      const clamped = props.index < 0 ? destList.length : Math.min(props.index, destList.length)
      destList.splice(clamped, 0, moved)
      syncIndices(destList)
      return moved
    }
  )

  const updateMock = vi.fn(async (id: number, patch: Partial<chrome.tabs.Tab> & { muted?: boolean }) => {
    const t =
      chromeTabs.find(x => x.id === id) ??
      [...otherWinTabs.values()].flat().find(x => x.id === id)
    if (t) {
      if (patch.pinned !== undefined) t.pinned = patch.pinned
      if (patch.muted !== undefined) t.mutedInfo = { muted: patch.muted }
      if (patch.active !== undefined) {
        for (const x of chromeTabs) x.active = x.id === id
      }
    }
    return t ?? makeTab(id, 0)
  })

  const duplicateMock = vi.fn(async (id: number) => makeTab(id + 100, chromeTabs.length))
  const windowCreateMock = vi.fn(async (opts: any) => ({ id: 999, incognito: Boolean(opts?.incognito) }))

  ;(globalThis as any).chrome = {
    tabs: {
      remove: removeMock,
      move: moveMock,
      update: updateMock,
      duplicate: duplicateMock,
      get: vi.fn(async (id: number) => {
        const found =
          chromeTabs.find(t => t.id === id) ??
          [...otherWinTabs.values()].flat().find(t => t.id === id)
        if (!found) throw new Error(`No tab ${id}`)
        return { ...found }
      }),
      query: vi.fn(async (q?: { windowId?: number }) => {
        if (q?.windowId !== undefined && q.windowId !== 1) {
          return (otherWinTabs.get(q.windowId) ?? []).map(t => ({ ...t }))
        }
        return chromeTabs.map(t => ({ ...t }))
      }),
    },
    windows: {
      get: vi.fn(async (id: number) => ({
        id,
        type: 'normal',
        incognito: id === 1 ? false : (otherWinMeta.get(id)?.incognito ?? false),
        focused: id === 1,
      })),
      getAll: vi.fn(async () => [
        { id: 1, type: 'normal', incognito: false, focused: true, tabs: chromeTabs.map(t => ({ ...t })) },
        ...extraWindows.map(w => ({
          id: w.id,
          type: 'normal',
          incognito: Boolean(w.incognito),
          focused: false,
          tabs: (otherWinTabs.get(w.id) ?? []).map(t => ({ ...t })),
        })),
      ]),
      create: windowCreateMock,
    },
    runtime: {
      sendMessage: vi.fn(async () => ({ ok: true })),
    },
  }

  const refreshChromeState = vi.fn(async () => {
    tabs.value = chromeTabs.map(t => ({ ...t, active: t.id === activeTabId.value }))
  })

  const win: any = {
    windowId: ref(1),
    tabs,
    groups: ref([]),
    savedPanels: ref<SavedPanel[]>([]),
    treeMeta,
    virtualGroupMap: ref<Record<number, string>>({}),
    settings: ref({ ...DEFAULT_SETTINGS }),
    activeView: ref<ActiveView>({ kind: 'ungrouped' }),
    activeTabId,
    ungroupedTabs: computed(() => tabs.value.filter(t => !t.pinned)),
    tabsByGroupId: computed(() => new Map()),
    tabsBySavedId: computed(() => new Map()),
    refreshChromeState,
    scheduleActiveSyncAfterRemove: vi.fn(),
    markTabActive: vi.fn((id: number) => {
      activeTabId.value = id
      tabs.value = tabs.value.map(t => ({ ...t, active: t.id === id }))
    }),
    mutateTreeMeta: vi.fn(async (updater: (m: TabTreeMap) => TabTreeMap | null) => {
      const next = updater({ ...treeMeta.value })
      if (next !== null) treeMeta.value = next
      return treeMeta.value
    }),
  }

  const activeTabList = computed(() => buildTabTree(tabs.value, treeMeta.value, activeTabId.value))

  const actions = useTabActions({
    win,
    isPopup: false,
    activeTabList,
    searchQuery,
    searchCursor,
    selectedIds,
    lastClickedId,
    dragOverPanelKey,
    tabMenu,
    groupMenu,
    closeMenus: () => {
      tabMenu.value = null
      groupMenu.value = null
    },
  })

  return {
    actions,
    win,
    tabs,
    treeMeta,
    activeTabId,
    selectedIds,
    tabMenu,
    removeMock,
    moveMock,
    updateMock,
    duplicateMock,
    windowCreateMock,
    getChromeOrder: () => chromeTabs.map(t => t.id),
    getWindowOrder: (winId: number) =>
      (winId === 1 ? chromeTabs : (otherWinTabs.get(winId) ?? [])).map(t => t.id),
  }
}

describe('Tab Tree Drag & Multi-Select UX Actions', () => {
  it('moves an entire parent+child tree under the last tab immediately on drop', async () => {
    const h = createHarness(
      [makeTab(1, 0, { active: true }), makeTab(2, 1), makeTab(3, 2)],
      { 2: { parentId: 1 } }
    )

    // Drag Parent 1 (tree [1, 2]) onto bottom ('after') of last tab 3
    await h.actions.handleDropTab(1, 3, 'after')

    expect(h.getChromeOrder()).toEqual([3, 1, 2])
    expect(h.tabs.value.map(t => t.id)).toEqual([3, 1, 2])
    expect(h.treeMeta.value[2]?.parentId).toBe(1)
    expect(h.treeMeta.value[1]?.parentId).toBeUndefined()
  })

  it('moves a nested subtree to the bottom as a root when dropped on the empty tail', async () => {
    const h = createHarness(
      [makeTab(1, 0, { active: true }), makeTab(2, 1), makeTab(3, 2), makeTab(4, 3)],
      { 2: { parentId: 1 }, 3: { parentId: 2 } }
    )

    // Drop child branch [2, 3] onto empty space below last tab (targetId = null)
    await h.actions.handleDropTab(2, null, 'after')

    expect(h.getChromeOrder()).toEqual([1, 4, 2, 3])
    expect(h.treeMeta.value[2]?.parentId).toBeUndefined()
    expect(h.treeMeta.value[3]?.parentId).toBe(2)
  })

  it('closes ONLY the clicked tab when hitting inline X while multiple tabs are highlighted', async () => {
    const h = createHarness([
      makeTab(1, 0, { active: true }),
      makeTab(2, 1),
      makeTab(3, 2),
      makeTab(4, 3),
    ])
    h.selectedIds.value = new Set([1, 2, 3])

    // Hitting X on highlighted tab 2 closes ONLY tab 2 and keeps {1, 3} highlighted
    await h.actions.closeTab(2)
    expect(h.removeMock).toHaveBeenCalledTimes(1)
    expect(h.removeMock).toHaveBeenCalledWith([2])
    expect([...h.selectedIds.value]).toEqual([1, 3])

    // Hitting X on unselected tab 4 closes ONLY tab 4 and keeps {1, 3} highlighted
    h.removeMock.mockClear()
    await h.actions.closeTab(4)
    expect(h.removeMock).toHaveBeenCalledWith([4])
    expect([...h.selectedIds.value]).toEqual([1, 3])
  })

  it('bulk-closes, mutes, pins, duplicates, and indents highlighted tabs ONLY via context menu', async () => {
    const h = createHarness([
      makeTab(1, 0, { active: true }),
      makeTab(2, 1, { mutedInfo: { muted: true } }),
      makeTab(3, 2),
      makeTab(4, 3),
    ])
    h.selectedIds.value = new Set([2, 3])

    // Right-clicking tab 2 (inside selection) targets [2, 3]
    const targets = h.actions.resolveContextTargetTabs(h.tabs.value[1])
    expect(targets.map(t => t.id)).toEqual([2, 3])

    // Uniform mute: since tab 3 is unmuted, mutes BOTH 2 and 3
    h.tabMenu.value = { tab: h.tabs.value[1], targetTabs: targets, x: 0, y: 0 }
    await h.actions.tabMenuAction('mute')
    expect(h.updateMock).toHaveBeenCalledWith(2, { muted: true })
    expect(h.updateMock).toHaveBeenCalledWith(3, { muted: true })

    // Multi-duplicate duplicates BOTH 2 and 3
    h.selectedIds.value = new Set([2, 3])
    h.tabMenu.value = { tab: h.tabs.value[1], targetTabs: targets, x: 0, y: 0 }
    await h.actions.tabMenuAction('duplicate')
    expect(h.duplicateMock).toHaveBeenCalledWith(2)
    expect(h.duplicateMock).toHaveBeenCalledWith(3)

    // Multi-indent indents BOTH 2 and 3 under tab 1
    h.selectedIds.value = new Set([2, 3])
    h.tabMenu.value = { tab: h.tabs.value[1], targetTabs: targets, x: 0, y: 0 }
    await h.actions.tabMenuAction('indent')
    expect(h.treeMeta.value[2]?.parentId).toBe(1)
    expect(h.treeMeta.value[3]?.parentId).toBe(1)

    // Context menu Close closes BOTH 2 and 3 and clears selection
    h.selectedIds.value = new Set([2, 3])
    h.tabMenu.value = { tab: h.tabs.value[1], targetTabs: targets, x: 0, y: 0 }
    await h.actions.tabMenuAction('close')
    expect(h.removeMock).toHaveBeenCalledWith([2, 3])
    expect(h.selectedIds.value.size).toBe(0)
  })

  it('right-clicking an unselected tab acts only on that tab without wiping existing selection', async () => {
    const h = createHarness([makeTab(1, 0, { active: true }), makeTab(2, 1), makeTab(3, 2)])
    h.selectedIds.value = new Set([1, 2])

    const targets = h.actions.resolveContextTargetTabs(h.tabs.value[2])
    expect(targets.map(t => t.id)).toEqual([3])

    h.tabMenu.value = { tab: h.tabs.value[2], targetTabs: targets, x: 0, y: 0 }
    await h.actions.tabMenuAction('close')
    expect(h.removeMock).toHaveBeenCalledWith([3])
    expect([...h.selectedIds.value]).toEqual([1, 2])
  })

  it('preserves multi-selection on mousedown so dragging selected tabs works, and activates on plain click', async () => {
    const h = createHarness([
      makeTab(1, 0, { active: true }),
      makeTab(2, 1),
      makeTab(3, 2),
      makeTab(4, 3),
    ])
    h.selectedIds.value = new Set([1, 2])

    // Mousedown on highlighted tab 1 must NOT wipe selection so drag can move [1, 2]
    const downEvt = new MouseEvent('mousedown', { button: 0 })
    await h.actions.activateTab(1, downEvt)
    expect([...h.selectedIds.value]).toEqual([1, 2])

    // Dragging tab 1 moves BOTH [1, 2] under tab 4
    await h.actions.handleDropTab(1, 4, 'after')
    expect(h.getChromeOrder()).toEqual([3, 4, 1, 2])
    expect(h.selectedIds.value.size).toBe(0)

    // Plain mousedown + click (without dragging) on highlighted tab 3 activates tab 3 and clears selection
    h.selectedIds.value = new Set([3, 4])
    await h.actions.activateTab(3, new MouseEvent('mousedown', { button: 0 }))
    expect([...h.selectedIds.value]).toEqual([3, 4])
    await h.actions.handleTabClick(3, new MouseEvent('click'))
    expect(h.activeTabId.value).toBe(3)
    expect(h.selectedIds.value.size).toBe(0)
  })

  it('drags a multi-tab tree from another window and nests it cleanly in the destination window', async () => {
    // Window 1 is the destination window ([1, 2]); Window 2 is the source window ([20, 21] where 21 is child of 20)
    const h = createHarness(
      [makeTab(1, 0, { active: true }), makeTab(2, 1)],
      { 21: { parentId: 20 } },
      [
        {
          id: 2,
          tabs: [
            makeTab(20, 0, { windowId: 2, title: 'Source Parent' }),
            makeTab(21, 1, { windowId: 2, title: 'Source Child' }),
          ],
        },
      ]
    )

    // Drag parent 20 from Window 2 and drop 'into' tab 1 in Window 1
    await h.actions.handleDropTab(20, 1, 'into', [20])

    expect(h.getChromeOrder()).toEqual([1, 20, 21, 2])
    expect(h.getWindowOrder(2)).toEqual([])
    expect(h.treeMeta.value[20]?.parentId).toBe(1)
    expect(h.treeMeta.value[21]?.parentId).toBe(20)
  })

  it('lists other open windows and handles Move to window and Open in private window context actions', async () => {
    const h = createHarness(
      [
        makeTab(1, 0, { active: true, url: 'https://alpha.example.com' }),
        makeTab(2, 1, { url: 'https://child.example.com' }),
        makeTab(3, 2, { url: 'https://beta.example.com' }),
      ],
      { 2: { parentId: 1 } },
      [
        {
          id: 2,
          tabs: [
            makeTab(50, 0, { windowId: 2, active: true, title: 'Docs Workspace' }),
            makeTab(51, 1, { windowId: 2, title: 'Notes' }),
          ],
        },
        {
          id: 3,
          incognito: true,
          tabs: [makeTab(60, 0, { windowId: 3, incognito: true, title: 'Secret' })],
        },
      ]
    )

    // Lists only other normal windows (excludes current window 1 and incognito window 3)
    const others = await h.actions.listOtherOpenWindows(false)
    expect(others).toEqual([{ id: 2, title: 'Docs Workspace', tabCount: 2 }])

    // Open in private window opens selected tab URLs in a new incognito window without closing originals
    h.selectedIds.value = new Set([1, 3])
    h.tabMenu.value = {
      tab: h.tabs.value[0],
      targetTabs: [h.tabs.value[0], h.tabs.value[2]],
      otherWindows: others,
      x: 0,
      y: 0,
    }
    await h.actions.tabMenuAction('open-private')
    expect(h.windowCreateMock).toHaveBeenCalledWith({
      url: ['https://alpha.example.com', 'https://beta.example.com'],
      incognito: true,
      focused: true,
    })
    expect(h.getChromeOrder()).toEqual([1, 2, 3])

    // Move parent tab 1 to Window 2 moves the entire subtree [1, 2] to Window 2 & preserves child link
    h.tabMenu.value = {
      tab: h.tabs.value[0],
      targetTabs: [h.tabs.value[0]],
      otherWindows: others,
      x: 0,
      y: 0,
    }
    await h.actions.tabMenuAction('move-window', 2)
    expect(h.getChromeOrder()).toEqual([3])
    expect(h.getWindowOrder(2)).toEqual([50, 51, 1, 2])
    expect(h.treeMeta.value[1]?.parentId).toBeUndefined()
    expect(h.treeMeta.value[2]?.parentId).toBe(1)
  })
})
