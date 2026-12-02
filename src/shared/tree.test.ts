import { describe, expect, it } from 'vitest'
import {
  applyDropToTreeMeta,
  buildTabTree,
  computeRawDropIndex,
  computeTabDropIndex,
  getAncestorIds,
  getSubtreeIds,
  indentTab,
  indentTabs,
  matchesMoveRule,
  outdentTab,
  outdentTabs,
  planSequentialTabMoves,
  reparentOnRemove,
  resolveDragSelection,
  setAllFolded,
  sortPanelTabsPreservingTrees,
  toggleFold,
  unfoldAncestors,
} from './tree'
import type { TabTreeMap } from './types'

function tab(
  id: number,
  index: number,
  opts: Partial<chrome.tabs.Tab> = {}
): chrome.tabs.Tab {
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

describe('Tab Tree Engine', () => {
  it('computes levels, child counts, folded visibility, and active-descendant flags', () => {
    const tabs = [tab(1, 0), tab(2, 1), tab(3, 2), tab(4, 3)]
    const meta: TabTreeMap = {
      1: { folded: true },
      2: { parentId: 1 },
      3: { parentId: 2 },
    }
    const nodes = buildTabTree(tabs, meta, 3)
    expect(
      nodes.map(n => [n.id, n.level, n.childCount, n.hidden, n.isActive, n.hasActiveDescendant])
    ).toEqual([
      [1, 0, 2, false, false, true],
      [2, 1, 1, true, false, true],
      [3, 2, 0, true, true, false],
      [4, 0, 0, false, false, false],
    ])
  })

  it('orders interleaved/out-of-order tabs in true DFS pre-order with exact tree guides', () => {
    // Parent 1 (idx 0), Unrelated 2 (idx 1), Child 3 of 1 (idx 2), Grandchild 4 of 3 (idx 3), Sibling 5 of 3 (idx 4)
    const tabs = [tab(1, 0), tab(2, 1), tab(3, 2), tab(4, 3), tab(5, 4)]
    const meta: TabTreeMap = {
      3: { parentId: 1 },
      4: { parentId: 3 },
      5: { parentId: 1 },
    }
    const nodes = buildTabTree(tabs, meta)
    expect(nodes.map(n => [n.id, n.level])).toEqual([
      [1, 0],
      [3, 1],
      [4, 2],
      [5, 1],
      [2, 0],
    ])
    // Node 3 has sibling 5 -> leaf elbow continues; Node 4 has depth-1 vertical continuation + depth-2 corner; Node 5 has depth-1 corner
    expect(nodes.find(n => n.id === 3)?.guides).toEqual([
      { depth: 1, isLeafElbow: true, continues: true },
    ])
    expect(nodes.find(n => n.id === 4)?.guides).toEqual([
      { depth: 1, isLeafElbow: false, continues: true },
      { depth: 2, isLeafElbow: true, continues: false },
    ])
    expect(nodes.find(n => n.id === 5)?.guides).toEqual([
      { depth: 1, isLeafElbow: true, continues: false },
    ])
  })

  it('safely breaks cyclic parent references', () => {
    const tabs = [tab(1, 0), tab(2, 1)]
    const meta: TabTreeMap = { 1: { parentId: 2 }, 2: { parentId: 1 } }
    const nodes = buildTabTree(tabs, meta)
    expect(nodes).toHaveLength(2)
    expect(nodes.every(n => n.level >= 0 && n.level <= 1)).toBe(true)
  })

  it('extracts full subtree IDs even when children precede parents in raw tab order', () => {
    const tabs = [tab(3, 0), tab(2, 1), tab(1, 2), tab(4, 3)]
    const meta: TabTreeMap = { 2: { parentId: 1 }, 3: { parentId: 2 } }
    expect(getSubtreeIds(1, tabs, meta)).toEqual([1, 2, 3])
    expect(getSubtreeIds(4, tabs, meta)).toEqual([4])
  })

  it('indents, outdents, folds, reparents on close, and refuses cross-branch indents', () => {
    const tabs = [tab(1, 0), tab(2, 1), tab(3, 2), tab(4, 3)]
    let meta: TabTreeMap = {}
    meta = indentTab(2, buildTabTree(tabs, meta), meta)
    expect(meta[2]?.parentId).toBe(1)

    // Tree: 1 -> 2, 3 -> 4. Trying to indent 4 (first child of 3) must NOT jump under 2!
    meta[4] = { parentId: 3 }
    const beforeCross = { ...meta }
    const afterCross = indentTab(4, buildTabTree(tabs, meta), meta)
    expect(afterCross).toEqual(beforeCross)

    meta[3] = { parentId: 2 }
    delete meta[4]
    meta = toggleFold(1, meta)
    expect(meta[1]?.folded).toBe(true)

    meta = reparentOnRemove(2, meta)
    expect(meta[2]).toBeUndefined()
    expect(meta[3]?.parentId).toBe(1)

    meta = outdentTab(3, meta)
    expect(meta[3]?.parentId).toBeUndefined()
  })

  it('unfolds only folded ancestors of an active tab and returns null when already visible', () => {
    const meta: TabTreeMap = {
      1: { folded: true },
      2: { parentId: 1, folded: true },
      3: { parentId: 2 },
      4: { folded: true },
    }
    expect(getAncestorIds(3, meta)).toEqual([2, 1])
    const unfolded = unfoldAncestors(3, meta)
    expect(unfolded).toEqual({
      2: { parentId: 1 },
      3: { parentId: 2 },
      4: { folded: true },
    })
    expect(unfoldAncestors(3, unfolded!)).toBeNull()
  })

  it('resolves multi-select drag selections preserving parent-child links and rejecting self/descendant targets', () => {
    const tabs = [tab(1, 0), tab(2, 1), tab(3, 2), tab(4, 3)]
    const meta: TabTreeMap = { 2: { parentId: 1 }, 3: { parentId: 2 } }

    // Selecting both parent 1 and child 2 moves [1, 2, 3] but only reparents root [1]
    const plan = resolveDragSelection(tabs, meta, [1, 2], 4)
    expect(plan).toEqual({ moveIds: [1, 2, 3], draggedRootIds: [1] })

    // Dropping onto descendant 3 is rejected
    expect(resolveDragSelection(tabs, meta, [1], 3)).toBeNull()

    // Applying drop onto null promotes dragged roots to top-level
    const droppedRoot = applyDropToTreeMeta({ 2: { parentId: 1 } }, [2], null, 'after')
    expect(droppedRoot[2]).toBeUndefined()

    // Dropping into folded target unfolds target and sets parentId
    const droppedInto = applyDropToTreeMeta({ 4: { folded: true } }, [1], 4, 'into')
    expect(droppedInto[1]?.parentId).toBe(4)
    expect(droppedInto[4]).toBeUndefined()
  })

  it('sorts panel tabs by title or URL without separating children from parents', () => {
    const tabs = [
      tab(1, 0, { title: 'Zebra', url: 'https://z.example.com' }),
      tab(2, 1, { title: 'Beta child', url: 'https://b.example.com' }),
      tab(3, 2, { title: 'Alpha child', url: 'https://a.example.com' }),
      tab(4, 3, { title: 'Apple', url: 'https://apple.example.com' }),
    ]
    const meta: TabTreeMap = { 2: { parentId: 1 }, 3: { parentId: 1 } }
    expect(sortPanelTabsPreservingTrees(tabs, meta, 'title')).toEqual([4, 1, 3, 2])
    expect(setAllFolded(tabs, meta, true)[1]?.folded).toBe(true)
    expect(setAllFolded(tabs, { ...meta, 1: { folded: true } }, false)[1]).toBeUndefined()
  })

  it('computes accurate move indices when dragging tabs upward, downward, into, and after subtrees', () => {
    const flat = [tab(1, 0), tab(2, 1), tab(3, 2), tab(4, 3)]
    expect(computeTabDropIndex(flat, {}, [1], 3, 'after')).toBe(2)
    expect(computeTabDropIndex(flat, {}, [1], 3, 'before')).toBe(1)
    expect(computeTabDropIndex(flat, {}, [4], 2, 'before')).toBe(1)
    expect(computeTabDropIndex(flat, {}, [4], 2, 'into')).toBe(2)

    // Dragging subtree [1, 2] downward after parent [3, 4] lands at index 2 ([3, 4, 1, 2])
    const nested: TabTreeMap = { 2: { parentId: 1 }, 4: { parentId: 3 } }
    expect(computeTabDropIndex(flat, nested, [1, 2], 3, 'after')).toBe(2)

    // Dragging tab 1 after folded parent 2 (whose child 3 is at index 2) skips past child 3 -> index 2
    const foldedParent: TabTreeMap = { 2: { folded: true }, 3: { parentId: 2 } }
    expect(computeTabDropIndex(flat, foldedParent, [1], 2, 'after')).toBe(2)
    expect(computeTabDropIndex(flat, foldedParent, [4], 2, 'after')).toBe(3)
  })

  it('plans exact sequential single-tab moves for dragging trees downward, upward, and under the last tab', () => {
    const applyMoves = (order: number[], steps: Array<{ tabId: number; index: number }>) => {
      const sim = order.slice()
      for (const s of steps) {
        const from = sim.indexOf(s.tabId)
        sim.splice(from, 1)
        sim.splice(s.index, 0, s.tabId)
      }
      return sim
    }

    // Dragging a 2-tab tree [1, 2] under the last tab [3] must land at [3, 1, 2]
    const treeUnderLast = planSequentialTabMoves([1, 2, 3], [1, 2], 3)
    expect(treeUnderLast.length).toBeGreaterThan(0)
    expect(applyMoves([1, 2, 3], treeUnderLast)).toEqual([3, 1, 2])

    // Dragging a 3-tab tree [1, 2, 3] under last tree [4, 5] -> [4, 5, 1, 2, 3]
    const bigTree = planSequentialTabMoves([1, 2, 3, 4, 5], [1, 2, 3], 5)
    expect(applyMoves([1, 2, 3, 4, 5], bigTree)).toEqual([4, 5, 1, 2, 3])

    // Dragging [1, 2] after 3 when 4 follows -> [3, 1, 2, 4]
    const mid = planSequentialTabMoves([1, 2, 3, 4], [1, 2], 3)
    expect(applyMoves([1, 2, 3, 4], mid)).toEqual([3, 1, 2, 4])

    // Dragging [3, 4] upward before 1 -> [3, 4, 1, 2]
    const up = planSequentialTabMoves([1, 2, 3, 4], [3, 4], 0)
    expect(applyMoves([1, 2, 3, 4], up)).toEqual([3, 4, 1, 2])

    // Dragging non-contiguous multi-select [1, 4] before 3 -> [2, 1, 4, 3, 5]
    const scattered = planSequentialTabMoves([1, 2, 3, 4, 5], [1, 4], 2)
    expect(applyMoves([1, 2, 3, 4, 5], scattered)).toEqual([2, 1, 4, 3, 5])

    // No-op drop returns zero moves
    expect(planSequentialTabMoves([1, 2, 3], [2, 3], 1)).toEqual([])

    // Raw drop index for 'after' skips entire target subtree
    const tabs = [tab(1, 0), tab(2, 1), tab(3, 2), tab(4, 3)]
    expect(computeRawDropIndex(tabs, { 4: { parentId: 3 } }, 3, 'after')).toBe(4)
  })

  it('indents and outdents multi-selected tabs cleanly without cross-nesting selected siblings', () => {
    const tabs = [tab(1, 0), tab(2, 1), tab(3, 2), tab(4, 3)]
    const nodes = buildTabTree(tabs, {})

    // Indenting siblings [2, 3] nests BOTH under 1 (not 3 under 2)
    const indented = indentTabs([2, 3], nodes, {})
    expect(indented[2]?.parentId).toBe(1)
    expect(indented[3]?.parentId).toBe(1)

    // Indenting parent+child [2, 3 (child of 2)] preserves child's link to 2
    const nestedMeta: TabTreeMap = { 3: { parentId: 2 } }
    const nestedNodes = buildTabTree(tabs, nestedMeta)
    const indentedNested = indentTabs([2, 3], nestedNodes, nestedMeta)
    expect(indentedNested[2]?.parentId).toBe(1)
    expect(indentedNested[3]?.parentId).toBe(2)

    // Outdenting parent+child [2 (child of 1), 3 (child of 2)] lifts 2 to root and keeps 3 under 2
    const outdented = outdentTabs([2, 3], indentedNested)
    expect(outdented[2]?.parentId).toBeUndefined()
    expect(outdented[3]?.parentId).toBe(2)
  })

  it('matches move rules with regex literals, plain regex, and fallback substring', () => {
    expect(
      matchesMoveRule('https://github.com/org/repo', {
        id: '1',
        active: true,
        pattern: '/github\\.com/i',
      })
    ).toBe(true)
    expect(
      matchesMoveRule('https://docs.google.com/doc', {
        id: '2',
        active: true,
        pattern: 'docs\\.google\\.com',
      })
    ).toBe(true)
    expect(
      matchesMoveRule('https://github.com/org', {
        id: '3',
        active: false,
        pattern: 'github.com',
      })
    ).toBe(false)
    expect(
      matchesMoveRule('https://example.com/[test]', {
        id: '4',
        active: true,
        pattern: '[test',
      })
    ).toBe(true)
  })
})
