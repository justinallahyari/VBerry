import type { TabTreeMap } from './types'
import {
  loadTreeMeta,
  loadVirtualGroupMap,
  saveTreeMeta,
  saveVirtualGroupMap,
  STORAGE_KEYS,
  withSessionLock,
} from './storage'
import { buildTabTree } from './tree'

interface PersistedTabRecord {
  url: string
  pinned?: boolean
  level: number
  parentIdx?: number
  folded?: boolean
  virtualGroupId?: string
}

interface PersistedWindowState {
  tabs: PersistedTabRecord[]
}

function getTabUrl(tab: chrome.tabs.Tab): string {
  const url = (tab.url || '').trim()
  const pending = (tab.pendingUrl || '').trim()
  if (url && url !== 'about:blank') return url
  return pending || url
}

function canonicalUrl(url: string): string {
  return url
    .split('#')[0]
    .replace(/^http:\/\//i, 'https://')
    .replace(/\/+$/, '')
}

function hasRestorableMeta(rec: PersistedTabRecord): boolean {
  return Boolean(
    rec.parentIdx !== undefined || (rec.level ?? 0) > 0 || rec.folded || rec.virtualGroupId
  )
}

function countPersistedMetaEntries(persisted: PersistedWindowState[]): number {
  let count = 0
  for (const win of persisted) {
    for (const rec of win.tabs ?? []) {
      if (hasRestorableMeta(rec)) count++
    }
  }
  return count
}

/**
 * Pure serializer: converts live windows + ephemeral tabId-based treeMeta & virtualGroups
 * into URL-ordered records that survive browser quit & reopen (when Chromium assigns new tab IDs).
 */
export function serializeWindowsState(
  windows: Array<{ tabs?: chrome.tabs.Tab[] }>,
  treeMeta: TabTreeMap,
  virtualGroups: Record<number, string>
): PersistedWindowState[] {
  const result: PersistedWindowState[] = []

  for (const win of windows) {
    const winTabs = (win.tabs ?? []).slice().sort((a, b) => a.index - b.index)
    if (!winTabs.length) continue

    const nodes = buildTabTree(winTabs, treeMeta)
    const nodeById = new Map(nodes.map(n => [n.id, n]))

    const includedTabs: Array<{ tab: chrome.tabs.Tab; url: string }> = []
    const tabIdToRecordIdx = new Map<number, number>()
    for (const tab of winTabs) {
      const url = getTabUrl(tab)
      if (!url) continue
      if (tab.id !== undefined) tabIdToRecordIdx.set(tab.id, includedTabs.length)
      includedTabs.push({ tab, url })
    }

    const records: PersistedTabRecord[] = includedTabs.map(({ tab, url }) => {
      const node = tab.id !== undefined ? nodeById.get(tab.id) : undefined
      const vid = tab.id !== undefined ? virtualGroups[tab.id] : undefined
      const parentIdx =
        !tab.pinned && node?.parentId !== undefined
          ? tabIdToRecordIdx.get(node.parentId)
          : undefined
      return {
        url,
        pinned: tab.pinned || undefined,
        level: tab.pinned ? 0 : (node?.level ?? 0),
        parentIdx,
        folded: node?.folded || undefined,
        virtualGroupId: !tab.pinned && vid ? vid : undefined,
      }
    })

    if (records.length) {
      result.push({ tabs: records })
    }
  }

  return result
}

/**
 * Pure matcher: maps newly-assigned tab IDs on browser restart back to their persisted
 * tree hierarchy (`parentIdx` or `level` -> `parentId`, `folded`) and `virtualGroupId`
 * via ordered URL matching.
 */
export function matchAndRebuildSession(
  currentWindows: Array<{ tabs?: chrome.tabs.Tab[] }>,
  persistedWindows: PersistedWindowState[]
): { treeMeta: TabTreeMap; virtualGroups: Record<number, string>; matchedMetaCount: number } {
  const treeMeta: TabTreeMap = {}
  const virtualGroups: Record<number, string> = {}
  const usedPersisted = new Set<number>()
  let matchedMetaCount = 0

  for (const win of currentWindows) {
    const winTabs = (win.tabs ?? []).slice().sort((a, b) => a.index - b.index)
    if (!winTabs.length) continue

    // Pick the persisted window with the highest ordered URL overlap (preferring exact matches)
    let bestIdx = -1
    let bestScore = 0
    for (let pi = 0; pi < persistedWindows.length; pi++) {
      if (usedPersisted.has(pi)) continue
      const pTabs = persistedWindows[pi].tabs
      let cursor = 0
      let score = 0
      for (const t of winTabs) {
        const u = getTabUrl(t)
        if (!u) continue
        let found = false
        for (let k = cursor; k < pTabs.length; k++) {
          if (pTabs[k].url === u) {
            score += 2
            cursor = k + 1
            found = true
            break
          }
        }
        if (!found) {
          const cu = canonicalUrl(u)
          if (cu) {
            for (let k = cursor; k < pTabs.length; k++) {
              if (canonicalUrl(pTabs[k].url) === cu) {
                score += 1
                cursor = k + 1
                break
              }
            }
          }
        }
      }
      if (score > bestScore) {
        bestScore = score
        bestIdx = pi
      }
    }

    if (bestIdx === -1) continue
    usedPersisted.add(bestIdx)
    const pTabs = persistedWindows[bestIdx].tabs

    // Pass 1: match tabs to persisted records in order (exact first, then canonical fallback)
    const recIdxToTabId = new Map<number, number>()
    const matchedRows: Array<{
      tabId: number
      pinned: boolean
      rec?: PersistedTabRecord
    }> = []
    let cursor = 0

    for (const tab of winTabs) {
      if (tab.id === undefined) continue
      if (tab.pinned) {
        matchedRows.push({ tabId: tab.id, pinned: true })
        continue
      }
      const u = getTabUrl(tab)
      let matched: PersistedTabRecord | undefined
      let matchedIdx = -1
      if (u) {
        for (let k = cursor; k < pTabs.length; k++) {
          if (!pTabs[k].pinned && pTabs[k].url === u) {
            matched = pTabs[k]
            matchedIdx = k
            cursor = k + 1
            break
          }
        }
        if (!matched) {
          const cu = canonicalUrl(u)
          if (cu) {
            for (let k = cursor; k < pTabs.length; k++) {
              if (!pTabs[k].pinned && canonicalUrl(pTabs[k].url) === cu) {
                matched = pTabs[k]
                matchedIdx = k
                cursor = k + 1
                break
              }
            }
          }
        }
      }
      if (matched && matchedIdx >= 0) {
        recIdxToTabId.set(matchedIdx, tab.id)
      }
      matchedRows.push({ tabId: tab.id, pinned: false, rec: matched })
    }

    // Pass 2: rebuild parentId (preferring exact parentIdx when persisted, falling back to levelStack)
    const levelStack: number[] = []
    for (const row of matchedRows) {
      if (row.pinned) {
        levelStack.length = 0
        continue
      }
      const matched = row.rec
      if (!matched) {
        levelStack[0] = row.tabId
        levelStack.length = 1
        continue
      }

      if (matched.virtualGroupId) {
        virtualGroups[row.tabId] = matched.virtualGroupId
      }

      const explicitParent =
        matched.parentIdx !== undefined ? recIdxToTabId.get(matched.parentIdx) : undefined
      const effectiveLvl = Math.min(Math.max(0, matched.level || 0), levelStack.length)
      const parentId =
        explicitParent !== undefined && explicitParent !== row.tabId
          ? explicitParent
          : effectiveLvl > 0
            ? levelStack[effectiveLvl - 1]
            : undefined

      if (parentId !== undefined) {
        treeMeta[row.tabId] = {
          parentId,
          folded: matched.folded || undefined,
        }
      } else if (matched.folded) {
        treeMeta[row.tabId] = { folded: true }
      }
      if (hasRestorableMeta(matched) && (treeMeta[row.tabId] || virtualGroups[row.tabId])) {
        matchedMetaCount++
      }
      levelStack[effectiveLvl] = row.tabId
      levelStack.length = effectiveLvl + 1
    }
  }

  return { treeMeta, virtualGroups, matchedMetaCount }
}

/**
 * Restore persisted tab tree & virtual group state on browser startup (after quit & reopen).
 * Tolerates Chrome's asynchronous SessionRestore by staying pending while windows/tabs are
 * still arriving and only marking the session settled once all persisted metadata is matched
 * or `opts.finalize` is passed after startup settles.
 */
export async function restorePersistedSessionIfNeeded(opts?: {
  finalize?: boolean
}): Promise<{ restored: boolean; settled: boolean }> {
  return withSessionLock(async () => {
    try {
      const sess = await chrome.storage.session.get([
        STORAGE_KEYS.sessionRestored,
        STORAGE_KEYS.treeMeta,
        STORAGE_KEYS.virtualGroups,
      ])
      const restoreState = sess[STORAGE_KEYS.sessionRestored]
      if (restoreState === true) return { restored: false, settled: true }

      const stored = await chrome.storage.local.get(STORAGE_KEYS.lastSession)
      const persisted = stored[STORAGE_KEYS.lastSession] as PersistedWindowState[] | undefined
      const expectedMetaCount = Array.isArray(persisted) ? countPersistedMetaEntries(persisted) : 0
      if (!Array.isArray(persisted) || persisted.length === 0 || expectedMetaCount === 0) {
        await chrome.storage.session.set({ [STORAGE_KEYS.sessionRestored]: true })
        return { restored: false, settled: true }
      }

      const windows = await chrome.windows.getAll({ populate: true, windowTypes: ['normal'] })
      const liveTabIds = new Set<number>()
      for (const win of windows) {
        for (const t of win.tabs ?? []) {
          if (t.id !== undefined) liveTabIds.add(t.id)
        }
      }

      const existingTree = (sess[STORAGE_KEYS.treeMeta] as TabTreeMap) ?? {}
      const existingVGroups = (sess[STORAGE_KEYS.virtualGroups] as Record<number, string>) ?? {}

      // If restore hasn't run yet and session already has live entries for open tabs
      // (e.g. extension update or SW wakeup mid-session), keep live state and mark settled.
      if (restoreState === undefined && liveTabIds.size > 0) {
        const hasLiveMeta =
          Object.keys(existingTree).some(id => liveTabIds.has(Number(id))) ||
          Object.keys(existingVGroups).some(id => liveTabIds.has(Number(id)))
        if (hasLiveMeta) {
          await chrome.storage.session.set({ [STORAGE_KEYS.sessionRestored]: true })
          return { restored: false, settled: true }
        }
      }

      const prevMatched = typeof restoreState === 'number' ? restoreState : -1
      const { treeMeta, virtualGroups, matchedMetaCount } = matchAndRebuildSession(
        windows,
        persisted
      )

      const improved =
        matchedMetaCount > prevMatched &&
        (Object.keys(treeMeta).length > 0 || Object.keys(virtualGroups).length > 0)

      if (improved) {
        const liveExistingTree: TabTreeMap = {}
        for (const [idStr, entry] of Object.entries(existingTree)) {
          const id = Number(idStr)
          if (liveTabIds.has(id)) liveExistingTree[id] = entry
        }
        const liveExistingVGroups: Record<number, string> = {}
        for (const [idStr, vid] of Object.entries(existingVGroups)) {
          const id = Number(idStr)
          if (liveTabIds.has(id)) liveExistingVGroups[id] = vid
        }

        if (Object.keys(treeMeta).length > 0) {
          await saveTreeMeta({ ...liveExistingTree, ...treeMeta })
        }
        if (Object.keys(virtualGroups).length > 0) {
          await saveVirtualGroupMap({ ...liveExistingVGroups, ...virtualGroups })
        }
      }

      const settled = matchedMetaCount >= expectedMetaCount || Boolean(opts?.finalize)
      await chrome.storage.session.set({
        [STORAGE_KEYS.sessionRestored]: settled
          ? true
          : Math.max(prevMatched, matchedMetaCount, 0),
      })
      return { restored: improved, settled }
    } catch {
      return { restored: false, settled: false }
    }
  })
}

/**
 * Persist current window tab trees & virtual groups to chrome.storage.local
 * so they survive quitting and reopening the browser.
 */
export async function persistCurrentSession(): Promise<void> {
  try {
    const [sess, treeMeta, virtualGroups, windows] = await Promise.all([
      chrome.storage.session.get(STORAGE_KEYS.sessionRestored),
      loadTreeMeta(),
      loadVirtualGroupMap(),
      chrome.windows.getAll({ populate: true, windowTypes: ['normal'] }),
    ])

    // Never overwrite persisted state on cold startup until restoration has settled
    if (sess[STORAGE_KEYS.sessionRestored] !== true) {
      return
    }

    const serialized = serializeWindowsState(windows, treeMeta, virtualGroups)
    if (serialized.length > 0) {
      await chrome.storage.local.set({ [STORAGE_KEYS.lastSession]: serialized })
    }
  } catch {
    // Ignore transient errors during window shutdown
  }
}
