import type { MoveRule, TabTreeMap, TreeGuide, TreeTabNode } from './types'

const MAX_TREE_DEPTH = 12

function setParentId(meta: TabTreeMap, id: number, parentId: number | undefined): void {
  const cur = meta[id]
  if (parentId !== undefined) {
    meta[id] = { ...cur, parentId }
    return
  }
  if (!cur) return
  const { parentId: _, ...rest } = cur
  if (Object.keys(rest).length) meta[id] = rest
  else delete meta[id]
}

/**
 * Resolve valid, cycle-free parent links scoped strictly to `tabs` in O(N).
 */
function buildAcyclicParentMap(
  tabs: chrome.tabs.Tab[],
  meta: TabTreeMap
): Map<number, number | undefined> {
  const validIds = new Set<number>()
  for (const t of tabs) {
    if (t.id !== undefined) validIds.add(t.id)
  }

  const parentMap = new Map<number, number | undefined>()
  for (const t of tabs) {
    if (t.id === undefined) continue
    const rawParent = meta[t.id]?.parentId
    parentMap.set(
      t.id,
      rawParent !== undefined && rawParent !== t.id && validIds.has(rawParent)
        ? rawParent
        : undefined
    )
  }

  // 3-color cycle detection: 0 = unvisited, 1 = visiting, 2 = done
  const state = new Map<number, 0 | 1 | 2>()
  for (const id of validIds) {
    if (state.get(id) === 2) continue
    const path: number[] = []
    let cur: number | undefined = id
    while (cur !== undefined && state.get(cur) !== 2) {
      if (state.get(cur) === 1) {
        // Break the back-edge that closed the cycle
        const closingNode = path[path.length - 1]
        if (closingNode !== undefined) parentMap.set(closingNode, undefined)
        break
      }
      state.set(cur, 1)
      path.push(cur)
      cur = parentMap.get(cur)
    }
    for (const nodeId of path) state.set(nodeId, 2)
  }

  return parentMap
}

/**
 * Build a flat, renderable DFS pre-order tree list from a panel's ordered Chrome tabs and tree
 * metadata. Strictly O(N), cycle-safe, immune to out-of-order Chrome tab indices, and precomputes
 * active-descendant flags and tree branch guides in the same walk.
 */
export function buildTabTree(
  tabs: chrome.tabs.Tab[],
  meta: TabTreeMap,
  activeTabId?: number | null
): TreeTabNode[] {
  const parentMap = buildAcyclicParentMap(tabs, meta)
  const roots: chrome.tabs.Tab[] = []
  const childrenByParent = new Map<number, chrome.tabs.Tab[]>()

  for (const tab of tabs) {
    if (tab.id === undefined) continue
    const parentId = parentMap.get(tab.id)
    if (parentId === undefined) {
      roots.push(tab)
    } else {
      let list = childrenByParent.get(parentId)
      if (!list) {
        list = []
        childrenByParent.set(parentId, list)
      }
      list.push(tab)
    }
  }

  const isNodeActive = (tab: chrome.tabs.Tab): boolean =>
    activeTabId !== undefined ? tab.id === activeTabId : Boolean(tab.active)

  const descendantCountCache = new Map<number, number>()
  const activeDescendantCache = new Map<number, boolean>()

  function computeSubtreeStats(id: number): { count: number; hasActive: boolean } {
    const cachedCount = descendantCountCache.get(id)
    if (cachedCount !== undefined) {
      return { count: cachedCount, hasActive: activeDescendantCache.get(id) ?? false }
    }
    const kids = childrenByParent.get(id)
    if (!kids || kids.length === 0) {
      descendantCountCache.set(id, 0)
      activeDescendantCache.set(id, false)
      return { count: 0, hasActive: false }
    }
    let count = kids.length
    let hasActive = false
    for (const child of kids) {
      const cid = child.id!
      const childStats = computeSubtreeStats(cid)
      count += childStats.count
      if (isNodeActive(child) || childStats.hasActive) hasActive = true
    }
    descendantCountCache.set(id, count)
    activeDescendantCache.set(id, hasActive)
    return { count, hasActive }
  }

  const nodes: TreeTabNode[] = []

  function visit(
    tab: chrome.tabs.Tab,
    depth: number,
    hidden: boolean,
    hasNextSibling: boolean,
    ancestorContinues: boolean[]
  ): void {
    const id = tab.id!
    const level = Math.min(MAX_TREE_DEPTH, depth)
    const stats = computeSubtreeStats(id)
    const folded = Boolean(meta[id]?.folded && stats.count > 0)

    const guides: TreeGuide[] = []
    if (level > 0) {
      for (let d = 1; d < level; d++) {
        if (ancestorContinues[d - 1]) {
          guides.push({ depth: d, isLeafElbow: false, continues: true })
        }
      }
      guides.push({ depth: level, isLeafElbow: true, continues: hasNextSibling })
    }

    nodes.push({
      tab,
      id,
      level,
      parentId: parentMap.get(id),
      hasChildren: stats.count > 0,
      childCount: stats.count,
      folded,
      hidden,
      isActive: isNodeActive(tab),
      hasActiveDescendant: stats.hasActive,
      guides,
    })

    const kids = childrenByParent.get(id)
    if (!kids?.length) return

    const nextAncestors =
      level > 0 && level < MAX_TREE_DEPTH
        ? [...ancestorContinues, hasNextSibling]
        : ancestorContinues
    const childrenHidden = hidden || folded

    for (let i = 0; i < kids.length; i++) {
      visit(kids[i], depth + 1, childrenHidden, i < kids.length - 1, nextAncestors)
    }
  }

  for (let i = 0; i < roots.length; i++) {
    visit(roots[i], 0, false, i < roots.length - 1, [])
  }

  return nodes
}

/**
 * Return [rootId, ...allDescendantIds] in depth-first tree order (safe even if tabs are out of order).
 */
export function getSubtreeIds(rootId: number, tabs: chrome.tabs.Tab[], meta: TabTreeMap): number[] {
  const parentMap = buildAcyclicParentMap(tabs, meta)
  if (!parentMap.has(rootId)) return [rootId]

  const childrenByParent = new Map<number, number[]>()
  for (const tab of tabs) {
    if (tab.id === undefined) continue
    const p = parentMap.get(tab.id)
    if (p !== undefined) {
      let list = childrenByParent.get(p)
      if (!list) {
        list = []
        childrenByParent.set(p, list)
      }
      list.push(tab.id)
    }
  }

  const result: number[] = []
  function collect(id: number): void {
    result.push(id)
    for (const childId of childrenByParent.get(id) ?? []) {
      collect(childId)
    }
  }
  collect(rootId)
  return result
}

/**
 * Return ancestor IDs of `tabId` from immediate parent upward (cycle-safe).
 */
export function getAncestorIds(tabId: number, meta: TabTreeMap): number[] {
  const ancestors: number[] = []
  const seen = new Set<number>([tabId])
  let cur = meta[tabId]?.parentId
  while (cur !== undefined && !seen.has(cur)) {
    seen.add(cur)
    ancestors.push(cur)
    cur = meta[cur]?.parentId
  }
  return ancestors
}

/**
 * Unfold any folded ancestors of `tabId`. Returns `null` if no ancestor was folded.
 */
export function unfoldAncestors(tabId: number, meta: TabTreeMap): TabTreeMap | null {
  const ancestors = getAncestorIds(tabId, meta)
  let changed = false
  const next: TabTreeMap = { ...meta }
  for (const aid of ancestors) {
    if (next[aid]?.folded) {
      const { folded: _, ...rest } = next[aid]
      if (Object.keys(rest).length) next[aid] = rest
      else delete next[aid]
      changed = true
    }
  }
  return changed ? next : null
}

export interface SequentialTabMove {
  tabId: number
  index: number
}

/**
 * Compute sequential single-tab `chrome.tabs.move(tabId, { index })` steps that move `moveIds`
 * to insertion slot `rawIdx` (in `tabOrder` BEFORE removal). Moving one tab at a time avoids
 * Chromium's `chrome.tabs.move(array)` forward-shift bug where dragging a multi-tab tree
 * downward under the last tab fails to move past it.
 */
export function planSequentialTabMoves(
  tabOrder: number[],
  moveIds: number[],
  rawIdx: number
): SequentialTabMove[] {
  const present = new Set(tabOrder)
  const orderedMoveIds = moveIds.filter(id => present.has(id))
  if (orderedMoveIds.length === 0) return []

  const moveSet = new Set(orderedMoveIds)
  const clampedRaw = Math.max(0, Math.min(rawIdx, tabOrder.length))

  // First non-moving tab at or after `rawIdx` anchors the insertion point (null = append to end)
  let anchorId: number | null = null
  for (let i = clampedRaw; i < tabOrder.length; i++) {
    if (!moveSet.has(tabOrder[i])) {
      anchorId = tabOrder[i]
      break
    }
  }

  // Short-circuit if tabs are already in the exact desired order
  const remaining = tabOrder.filter(id => !moveSet.has(id))
  const desired =
    anchorId === null
      ? [...remaining, ...orderedMoveIds]
      : [
          ...remaining.slice(0, remaining.indexOf(anchorId)),
          ...orderedMoveIds,
          ...remaining.slice(remaining.indexOf(anchorId)),
        ]
  if (desired.length === tabOrder.length && desired.every((id, i) => id === tabOrder[i])) {
    return []
  }

  const sim = tabOrder.slice()
  const steps: SequentialTabMove[] = []
  for (const id of orderedMoveIds) {
    const curIdx = sim.indexOf(id)
    if (curIdx === -1) continue
    let destIdx: number
    if (anchorId === null) {
      destIdx = sim.length - 1
    } else {
      const anchorIdx = sim.indexOf(anchorId)
      destIdx = curIdx < anchorIdx ? anchorIdx - 1 : anchorIdx
    }
    if (curIdx !== destIdx) {
      steps.push({ tabId: id, index: destIdx })
      sim.splice(curIdx, 1)
      sim.splice(destIdx, 0, id)
    }
  }

  return steps
}

/**
 * Compute the raw insertion boundary (0..tabs.length, BEFORE removal) for dropping relative to `targetId`.
 */
export function computeRawDropIndex(
  tabs: chrome.tabs.Tab[],
  meta: TabTreeMap,
  targetId: number,
  position: 'before' | 'into' | 'after'
): number {
  const targetTab = tabs.find(t => t.id === targetId)
  if (!targetTab) return tabs.length

  if (position === 'before') return targetTab.index
  if (position === 'into') return targetTab.index + 1

  const targetSubtree = new Set(getSubtreeIds(targetId, tabs, meta))
  let maxIdx = targetTab.index
  for (const t of tabs) {
    if (t.id !== undefined && targetSubtree.has(t.id) && t.index > maxIdx) {
      maxIdx = t.index
    }
  }
  return maxIdx + 1
}

/**
 * Compute the post-removal target index when dropping `subtreeIds` relative to `targetId`.
 */
export function computeTabDropIndex(
  tabs: chrome.tabs.Tab[],
  meta: TabTreeMap,
  subtreeIds: number[],
  targetId: number,
  position: 'before' | 'into' | 'after'
): number {
  const targetTab = tabs.find(t => t.id === targetId)
  if (!targetTab) return 0

  const rawIdx = computeRawDropIndex(tabs, meta, targetId, position)
  const movingSet = new Set(subtreeIds)
  let beforeCount = 0
  for (const t of tabs) {
    if (t.id !== undefined && movingSet.has(t.id) && t.index < rawIdx) {
      beforeCount++
    }
  }
  return Math.max(0, rawIdx - beforeCount)
}

export interface TabDropPlan {
  moveIds: number[]
  draggedRootIds: number[]
}

/**
 * Resolve the exact deduplicated set of tab IDs to move (including full subtrees) and the top-level
 * dragged root IDs to reparent. Returns `null` if the drop target is inside the dragged selection.
 */
export function resolveDragSelection(
  tabs: chrome.tabs.Tab[],
  meta: TabTreeMap,
  draggedIds: number[],
  targetId: number | null
): TabDropPlan | null {
  const draggedInputSet = new Set(draggedIds)
  if (draggedInputSet.size === 0) return null

  const nodes = buildTabTree(tabs, meta)
  const moveIds: number[] = []
  const moveSet = new Set<number>()
  const draggedRootIds: number[] = []

  for (const node of nodes) {
    const parentIncluded = node.parentId !== undefined && moveSet.has(node.parentId)
    if (parentIncluded) {
      moveSet.add(node.id)
      moveIds.push(node.id)
    } else if (draggedInputSet.has(node.id)) {
      moveSet.add(node.id)
      moveIds.push(node.id)
      draggedRootIds.push(node.id)
    }
  }

  if (moveIds.length === 0) return null
  if (targetId !== null && moveSet.has(targetId)) return null
  return { moveIds, draggedRootIds }
}

/**
 * Pure update of `TabTreeMap` after dropping `draggedRootIds` at `targetId` (`null` = root at end).
 */
export function applyDropToTreeMeta(
  meta: TabTreeMap,
  draggedRootIds: number[],
  targetId: number | null,
  position: 'before' | 'into' | 'after'
): TabTreeMap {
  const next: TabTreeMap = { ...meta }
  if (targetId === null) {
    for (const id of draggedRootIds) setParentId(next, id, undefined)
    return next
  }

  if (position === 'into') {
    for (const id of draggedRootIds) {
      if (id !== targetId) setParentId(next, id, targetId)
    }
    if (next[targetId]?.folded) {
      const { folded: _, ...rest } = next[targetId]
      if (Object.keys(rest).length) next[targetId] = rest
      else delete next[targetId]
    }
    return next
  }

  const targetParent = next[targetId]?.parentId
  for (const id of draggedRootIds) {
    const newParent = targetParent !== undefined && targetParent !== id ? targetParent : undefined
    setParentId(next, id, newParent)
  }
  return next
}

/**
 * Indent a tab under the nearest preceding sibling at the same level (never crossing into another branch).
 */
export function indentTab(
  tabId: number,
  nodes: TreeTabNode[],
  meta: TabTreeMap,
  skipIds?: Set<number>
): TabTreeMap {
  const idx = nodes.findIndex(n => n.id === tabId)
  if (idx <= 0) return meta
  const target = nodes[idx]
  if (target.level >= MAX_TREE_DEPTH) return meta

  for (let i = idx - 1; i >= 0; i--) {
    const candidate = nodes[i]
    if (candidate.level < target.level) break
    if (skipIds?.has(candidate.id)) continue
    if (!candidate.hidden && candidate.level === target.level) {
      return {
        ...meta,
        [tabId]: { ...meta[tabId], parentId: candidate.id },
        [candidate.id]: { ...meta[candidate.id], folded: false },
      }
    }
  }
  return meta
}

/**
 * Outdent a tab one level (adopt its grandparent as parent).
 */
export function outdentTab(tabId: number, meta: TabTreeMap): TabTreeMap {
  const cur = meta[tabId]
  if (!cur?.parentId) return meta
  const next: TabTreeMap = { ...meta }
  setParentId(next, tabId, meta[cur.parentId]?.parentId)
  return next
}

function getSelectedRoots(tabIds: number[], meta: TabTreeMap): number[] {
  const set = new Set(tabIds)
  return tabIds.filter(id => !getAncestorIds(id, meta).some(aid => set.has(aid)))
}

/**
 * Indent one or more selected tabs together (preserving internal parent-child links and
 * keeping selected siblings at the same depth under their nearest unselected preceding sibling).
 */
export function indentTabs(tabIds: number[], nodes: TreeTabNode[], meta: TabTreeMap): TabTreeMap {
  const selectedSet = new Set(tabIds)
  const roots = getSelectedRoots(tabIds, meta)
  let next = meta
  for (const id of roots) {
    next = indentTab(id, nodes, next, selectedSet)
  }
  return next
}

/**
 * Outdent one or more selected tabs together (preserving internal parent-child links).
 */
export function outdentTabs(tabIds: number[], meta: TabTreeMap): TabTreeMap {
  const roots = getSelectedRoots(tabIds, meta)
  let next = meta
  for (const id of roots) {
    next = outdentTab(id, next)
  }
  return next
}

/**
 * Reparent direct children of a closed or pinned tab to its parent, and remove the tab's own entry.
 */
export function reparentOnRemove(removedTabId: number, meta: TabTreeMap): TabTreeMap {
  const next: TabTreeMap = { ...meta }
  const grandParent = next[removedTabId]?.parentId
  delete next[removedTabId]
  for (const [idStr, entry] of Object.entries(next)) {
    if (entry.parentId === removedTabId) {
      setParentId(next, Number(idStr), grandParent)
    }
  }
  return next
}

export function toggleFold(tabId: number, meta: TabTreeMap): TabTreeMap {
  const cur = meta[tabId]
  const nextFolded = !cur?.folded
  if (nextFolded) {
    return { ...meta, [tabId]: { ...cur, folded: true } }
  }
  if (!cur) return meta
  const next: TabTreeMap = { ...meta }
  const { folded: _, ...rest } = cur
  if (Object.keys(rest).length) next[tabId] = rest
  else delete next[tabId]
  return next
}

export function setAllFolded(
  panelTabs: chrome.tabs.Tab[],
  meta: TabTreeMap,
  folded: boolean
): TabTreeMap {
  const nodes = buildTabTree(panelTabs, meta)
  const next: TabTreeMap = { ...meta }
  for (const n of nodes) {
    if (!n.hasChildren) continue
    if (folded) {
      next[n.id] = { ...next[n.id], folded: true }
    } else if (next[n.id]?.folded) {
      const { folded: _, ...rest } = next[n.id]
      if (Object.keys(rest).length) next[n.id] = rest
      else delete next[n.id]
    }
  }
  return next
}

/**
 * Sort a panel's tabs by title or URL while keeping every parent and its subtree intact.
 */
export function sortPanelTabsPreservingTrees(
  panelTabs: chrome.tabs.Tab[],
  meta: TabTreeMap,
  by: 'title' | 'url'
): number[] {
  const parentMap = buildAcyclicParentMap(panelTabs, meta)
  const roots: chrome.tabs.Tab[] = []
  const childrenByParent = new Map<number, chrome.tabs.Tab[]>()

  for (const tab of panelTabs) {
    if (tab.id === undefined) continue
    const p = parentMap.get(tab.id)
    if (p === undefined) {
      roots.push(tab)
    } else {
      let list = childrenByParent.get(p)
      if (!list) {
        list = []
        childrenByParent.set(p, list)
      }
      list.push(tab)
    }
  }

  const compare = (a: chrome.tabs.Tab, b: chrome.tabs.Tab): number => {
    const av = (by === 'url' ? a.url || a.pendingUrl : a.title) || ''
    const bv = (by === 'url' ? b.url || b.pendingUrl : b.title) || ''
    return av.localeCompare(bv, undefined, { sensitivity: 'base' })
  }

  const orderedIds: number[] = []
  function emitSorted(list: chrome.tabs.Tab[]): void {
    const sorted = [...list].sort(compare)
    for (const tab of sorted) {
      const id = tab.id!
      orderedIds.push(id)
      const kids = childrenByParent.get(id)
      if (kids?.length) emitSorted(kids)
    }
  }

  emitSorted(roots)
  return orderedIds
}

/**
 * Match a URL against a Sidebery/VBerry MoveRule pattern.
 * Supports `/regex/flags`, plain regex, or substring/domain match.
 */
export function matchesMoveRule(url: string, rule: MoveRule): boolean {
  if (!rule.active || !rule.pattern.trim() || !url) return false
  const pattern = rule.pattern.trim()
  const regexLiteral = pattern.match(/^\/(.+)\/([gimsuy]*)$/)
  if (regexLiteral) {
    try {
      return new RegExp(regexLiteral[1], regexLiteral[2]).test(url)
    } catch {
      return false
    }
  }
  try {
    return new RegExp(pattern, 'i').test(url)
  } catch {
    return url.toLowerCase().includes(pattern.toLowerCase())
  }
}
