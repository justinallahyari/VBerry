import {
  DEFAULT_SETTINGS,
  DEFAULT_SYNC_CONFIG,
  type SavedPanel,
  type Settings,
  type SyncConfig,
  type SyncStateMeta,
  type TabTreeMap,
  type VBerrySnapshot,
} from './types'

export const STORAGE_KEYS = {
  settings: 'vberry_settings',
  savedPanels: 'vberry_saved_panels',
  snapshots: 'vberry_snapshots',
  syncConfig: 'vberry_sync_config',
  syncMeta: 'vberry_sync_meta',
  treeMeta: 'vberry_tree_meta',
  virtualGroups: 'vberry_virtual_groups',
  lastSession: 'vberry_last_session',
  sessionRestored: 'vberry_session_restored',
  recentBookmarks: 'vberry_recent_bookmarks',
} as const

const MAX_DELETED_SNAPSHOT_IDS = 150

/**
 * Unwrap Vue reactive Proxies into plain JSON-safe values before writing to chrome.storage
 * (Chromium's extension storage serializer can turn Proxy(Array) into a plain `{}` object).
 */
export function toPlain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value))
}

export function resolveBarPositions(
  settings: Pick<Settings, 'combinePanelsAndGroups' | 'panelButtonsPosition' | 'groupsBarPosition'>
): {
  dockPos: Settings['panelButtonsPosition']
  groupsPos: Settings['groupsBarPosition']
} {
  const pos = settings.panelButtonsPosition
  const dockPos =
    settings.combinePanelsAndGroups && (pos === 'left' || pos === 'right') ? 'top' : pos
  const groupsPos = settings.combinePanelsAndGroups ? dockPos : settings.groupsBarPosition
  return { dockPos, groupsPos }
}

export function toArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[]
  if (value && typeof value === 'object') {
    return Object.values(value as Record<string, T>).filter(
      v => v !== null && typeof v === 'object'
    )
  }
  return []
}

export function normalizeSettings(raw: unknown): Settings {
  const obj = { ...(raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}) }
  delete obj.accentColor
  const overrides =
    obj.themeOverrides &&
    typeof obj.themeOverrides === 'object' &&
    !Array.isArray(obj.themeOverrides)
      ? (obj.themeOverrides as Settings['themeOverrides'])
      : {}
  const isEdgePos = (v: unknown): v is 'top' | 'bottom' | 'left' | 'right' =>
    v === 'top' || v === 'bottom' || v === 'left' || v === 'right'
  const clampBarSize = (v: unknown, min: number, max: number, fallback: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : fallback

  const validDockPos = isEdgePos(obj.panelButtonsPosition)
    ? obj.panelButtonsPosition
    : DEFAULT_SETTINGS.panelButtonsPosition
  const validGroupsPos = isEdgePos(obj.groupsBarPosition)
    ? obj.groupsBarPosition
    : DEFAULT_SETTINGS.groupsBarPosition
  const validSearchPos =
    obj.searchBarPosition === 'top' || obj.searchBarPosition === 'bottom'
      ? obj.searchBarPosition
      : DEFAULT_SETTINGS.searchBarPosition
  const combinePanelsAndGroups =
    typeof obj.combinePanelsAndGroups === 'boolean'
      ? obj.combinePanelsAndGroups
      : DEFAULT_SETTINGS.combinePanelsAndGroups
  const panelBarSize = clampBarSize(obj.panelBarSize, 30, 80, DEFAULT_SETTINGS.panelBarSize)
  const groupsBarSize = clampBarSize(obj.groupsBarSize, 30, 160, DEFAULT_SETTINGS.groupsBarSize)
  const searchBarSize = clampBarSize(obj.searchBarSize, 30, 72, DEFAULT_SETTINGS.searchBarSize)
  const fallbackTabHeight = obj.density === 'compact' ? 24 : DEFAULT_SETTINGS.tabHeight
  const tabHeight = clampBarSize(obj.tabHeight, 20, 48, fallbackTabHeight)
  const tabGap = clampBarSize(obj.tabGap, 0, 12, DEFAULT_SETTINGS.tabGap)
  const noNestedTabGap =
    typeof obj.noNestedTabGap === 'boolean' ? obj.noNestedTabGap : DEFAULT_SETTINGS.noNestedTabGap
  return {
    ...DEFAULT_SETTINGS,
    ...(obj as Partial<Settings>),
    combinePanelsAndGroups,
    panelButtonsPosition: validDockPos,
    groupsBarPosition: validGroupsPos,
    searchBarPosition: validSearchPos,
    panelBarSize,
    groupsBarSize,
    searchBarSize,
    tabHeight,
    tabGap,
    noNestedTabGap,
    customThemes: toArray(obj.customThemes),
    themeOverrides: overrides,
  }
}

export function normalizeSyncConfig(raw: unknown): SyncConfig {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Partial<SyncConfig>
  return {
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : DEFAULT_SYNC_CONFIG.enabled,
    syncSettings:
      typeof obj.syncSettings === 'boolean' ? obj.syncSettings : DEFAULT_SYNC_CONFIG.syncSettings,
    syncSnapshots:
      typeof obj.syncSnapshots === 'boolean'
        ? obj.syncSnapshots
        : DEFAULT_SYNC_CONFIG.syncSnapshots,
  }
}

export function normalizeSyncMeta(raw: unknown, fallbackDeviceId?: string): SyncStateMeta {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Partial<SyncStateMeta>
  return {
    deviceId:
      typeof obj.deviceId === 'string' && obj.deviceId
        ? obj.deviceId
        : (fallbackDeviceId ?? uid('dev')),
    settingsUpdatedAt: typeof obj.settingsUpdatedAt === 'number' ? obj.settingsUpdatedAt : 0,
    snapshotsUpdatedAt: typeof obj.snapshotsUpdatedAt === 'number' ? obj.snapshotsUpdatedAt : 0,
    appliedSettingsRev: typeof obj.appliedSettingsRev === 'number' ? obj.appliedSettingsRev : 0,
    appliedSnapshotsRev: typeof obj.appliedSnapshotsRev === 'number' ? obj.appliedSnapshotsRev : 0,
    deletedSnapshotIds: Array.isArray(obj.deletedSnapshotIds)
      ? obj.deletedSnapshotIds.filter((x): x is string => typeof x === 'string')
      : [],
    lastSyncedAt: typeof obj.lastSyncedAt === 'number' ? obj.lastSyncedAt : null,
    lastError: typeof obj.lastError === 'string' ? obj.lastError : null,
    bytesInUse: typeof obj.bytesInUse === 'number' ? obj.bytesInUse : 0,
    syncedSnapshotCount: typeof obj.syncedSnapshotCount === 'number' ? obj.syncedSnapshotCount : 0,
    totalSnapshotCount: typeof obj.totalSnapshotCount === 'number' ? obj.totalSnapshotCount : 0,
  }
}

function nextRevision(updatedAt: number, appliedRev: number): number {
  return Math.max(Date.now(), updatedAt + 1, appliedRev + 1)
}

export async function loadSyncConfig(): Promise<SyncConfig> {
  try {
    const res = await chrome.storage.local.get(STORAGE_KEYS.syncConfig)
    return normalizeSyncConfig(res?.[STORAGE_KEYS.syncConfig])
  } catch {
    return { ...DEFAULT_SYNC_CONFIG }
  }
}

export async function saveSyncConfig(patch: Partial<SyncConfig>): Promise<SyncConfig> {
  const cur = await loadSyncConfig()
  const next = toPlain({ ...cur, ...patch })
  await chrome.storage.local.set({ [STORAGE_KEYS.syncConfig]: next })
  return next
}

export async function loadSyncMeta(): Promise<SyncStateMeta> {
  try {
    const res = await chrome.storage.local.get(STORAGE_KEYS.syncMeta)
    return normalizeSyncMeta(res?.[STORAGE_KEYS.syncMeta])
  } catch {
    return normalizeSyncMeta(undefined)
  }
}

export async function saveSyncMeta(patch: Partial<SyncStateMeta>): Promise<SyncStateMeta> {
  const cur = await loadSyncMeta()
  const next = toPlain({ ...cur, ...patch })
  await chrome.storage.local.set({ [STORAGE_KEYS.syncMeta]: next })
  return next
}

export async function loadSettings(): Promise<Settings> {
  const res = await chrome.storage.local.get(STORAGE_KEYS.settings)
  return normalizeSettings(res[STORAGE_KEYS.settings])
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const [current, meta] = await Promise.all([loadSettings(), loadSyncMeta()])
  const next = toPlain({ ...current, ...patch })
  const nextMeta: SyncStateMeta = {
    ...meta,
    settingsUpdatedAt: nextRevision(meta.settingsUpdatedAt, meta.appliedSettingsRev),
  }
  await chrome.storage.local.set({
    [STORAGE_KEYS.settings]: next,
    [STORAGE_KEYS.syncMeta]: nextMeta,
  })
  return next
}

export async function loadSavedPanels(): Promise<SavedPanel[]> {
  const res = await chrome.storage.local.get(STORAGE_KEYS.savedPanels)
  return toArray<SavedPanel>(res[STORAGE_KEYS.savedPanels])
}

export async function saveSavedPanels(panels: SavedPanel[]): Promise<void> {
  const meta = await loadSyncMeta()
  const nextMeta: SyncStateMeta = {
    ...meta,
    settingsUpdatedAt: nextRevision(meta.settingsUpdatedAt, meta.appliedSettingsRev),
  }
  await chrome.storage.local.set({
    [STORAGE_KEYS.savedPanels]: toPlain(Array.from(panels)),
    [STORAGE_KEYS.syncMeta]: nextMeta,
  })
}

export async function loadSnapshots(): Promise<VBerrySnapshot[]> {
  const res = await chrome.storage.local.get(STORAGE_KEYS.snapshots)
  return toArray<VBerrySnapshot>(res[STORAGE_KEYS.snapshots])
}

export async function saveSnapshots(snapshots: VBerrySnapshot[]): Promise<void> {
  const plain = toPlain(Array.from(snapshots))
  const [prev, meta] = await Promise.all([
    loadSnapshots().catch(() => [] as VBerrySnapshot[]),
    loadSyncMeta(),
  ])
  const nextIds = new Set(plain.map(s => s.id))
  const removedIds = prev.map(s => s.id).filter(id => id && !nextIds.has(id))
  const deletedSet = new Set(meta.deletedSnapshotIds.filter(id => !nextIds.has(id)))
  for (const id of removedIds) deletedSet.add(id)
  const deletedSnapshotIds = [...deletedSet].slice(-MAX_DELETED_SNAPSHOT_IDS)

  const nextMeta: SyncStateMeta = {
    ...meta,
    snapshotsUpdatedAt: nextRevision(meta.snapshotsUpdatedAt, meta.appliedSnapshotsRev),
    deletedSnapshotIds,
    totalSnapshotCount: plain.length,
  }
  await chrome.storage.local.set({
    [STORAGE_KEYS.snapshots]: plain,
    [STORAGE_KEYS.syncMeta]: nextMeta,
  })
}

export async function applySyncedConfigToLocal(
  settings: Settings,
  savedPanels: SavedPanel[],
  remoteRev: number,
  metaPatch?: Partial<SyncStateMeta>
): Promise<void> {
  const meta = await loadSyncMeta()
  const nextMeta: SyncStateMeta = {
    ...meta,
    ...metaPatch,
    settingsUpdatedAt: remoteRev,
    appliedSettingsRev: remoteRev,
  }
  await chrome.storage.local.set({
    [STORAGE_KEYS.settings]: toPlain(normalizeSettings(settings)),
    [STORAGE_KEYS.savedPanels]: toPlain(Array.from(savedPanels)),
    [STORAGE_KEYS.syncMeta]: nextMeta,
  })
}

export async function applySyncedSnapshotsToLocal(
  snapshots: VBerrySnapshot[],
  deletedSnapshotIds: string[],
  remoteRev: number,
  metaPatch?: Partial<SyncStateMeta>
): Promise<void> {
  const plain = toPlain(Array.from(snapshots))
  const meta = await loadSyncMeta()
  const nextMeta: SyncStateMeta = {
    ...meta,
    ...metaPatch,
    snapshotsUpdatedAt: remoteRev,
    appliedSnapshotsRev: remoteRev,
    deletedSnapshotIds: deletedSnapshotIds.slice(-MAX_DELETED_SNAPSHOT_IDS),
    totalSnapshotCount: plain.length,
  }
  await chrome.storage.local.set({
    [STORAGE_KEYS.snapshots]: plain,
    [STORAGE_KEYS.syncMeta]: nextMeta,
  })
}

export async function loadRecentBookmarkUrls(): Promise<string[]> {
  try {
    const res = await chrome.storage.local.get(STORAGE_KEYS.recentBookmarks)
    const raw = res[STORAGE_KEYS.recentBookmarks]
    return Array.isArray(raw) ? raw.filter((u): u is string => typeof u === 'string') : []
  } catch {
    return []
  }
}

export async function recordRecentBookmark(url: string): Promise<void> {
  if (!url) return
  try {
    const prev = await loadRecentBookmarkUrls()
    const next = [url, ...prev.filter(u => u !== url)].slice(0, 50)
    await chrome.storage.local.set({ [STORAGE_KEYS.recentBookmarks]: next })
  } catch {
    // Ignore storage errors
  }
}

let sessionLockChain: Promise<unknown> = Promise.resolve()

/**
 * Serialize read-modify-write operations on chrome.storage.session so bursty
 * Chrome events (bulk discard onReplaced, bulk close onRemoved, bulk onCreated)
 * can never read stale state and overwrite each other.
 */
export function withSessionLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = sessionLockChain.then(fn, fn)
  sessionLockChain = next.catch(() => {})
  return next
}

function updateSessionRecord<T extends Record<number, unknown>>(
  load: () => Promise<T>,
  save: (val: T) => Promise<void>,
  updater: (current: T) => T | null
): Promise<T> {
  return withSessionLock(async () => {
    const current = await load()
    const next = updater({ ...current })
    if (next === null) return current
    await save(next)
    return next
  })
}

export function updateTreeMeta(
  updater: (meta: TabTreeMap) => TabTreeMap | null
): Promise<TabTreeMap> {
  return updateSessionRecord(loadTreeMeta, saveTreeMeta, updater)
}

export function updateVirtualGroupMap(
  updater: (map: Record<number, string>) => Record<number, string> | null
): Promise<Record<number, string>> {
  return updateSessionRecord(loadVirtualGroupMap, saveVirtualGroupMap, updater)
}

/**
 * Atomically remap tab IDs in both `treeMeta` (entry keys + all `parentId` pointers,
 * including unfolded root parents) and `virtualGroups` after Chrome replaces tab IDs
 * on `chrome.tabs.discard()` or prerender swap.
 */
export async function remapReplacedTabIds(remaps: Map<number, number>): Promise<void> {
  if (remaps.size === 0) return
  await withSessionLock(async () => {
    const [meta, vmap] = await Promise.all([loadTreeMeta(), loadVirtualGroupMap()])

    // Resolve chains (e.g. A -> B -> C) to final target IDs
    const resolve = (id: number): number => {
      let cur = id
      let guard = 0
      while (remaps.has(cur) && guard++ < 10) cur = remaps.get(cur)!
      return cur
    }

    let metaChanged = false
    const nextMeta: TabTreeMap = {}
    for (const [keyStr, entry] of Object.entries(meta)) {
      const oldKey = Number(keyStr)
      const newKey = resolve(oldKey)
      const oldParent = entry.parentId
      const newParent = oldParent !== undefined ? resolve(oldParent) : undefined
      if (newKey !== oldKey || newParent !== oldParent) metaChanged = true
      nextMeta[newKey] = newParent !== undefined ? { ...entry, parentId: newParent } : { ...entry }
    }

    let vmapChanged = false
    const nextVmap: Record<number, string> = {}
    for (const [keyStr, panelId] of Object.entries(vmap)) {
      const oldKey = Number(keyStr)
      const newKey = resolve(oldKey)
      if (newKey !== oldKey) vmapChanged = true
      nextVmap[newKey] = panelId
    }

    await Promise.all([
      metaChanged ? saveTreeMeta(nextMeta) : Promise.resolve(),
      vmapChanged ? saveVirtualGroupMap(nextVmap) : Promise.resolve(),
    ])
  })
}

async function loadSessionRecord<T>(key: string): Promise<T> {
  try {
    const res = await chrome.storage.session.get(key)
    return (res[key] as T) ?? ({} as T)
  } catch {
    return {} as T
  }
}

async function saveSessionRecord(key: string, value: unknown): Promise<void> {
  try {
    await chrome.storage.session.set({ [key]: toPlain(value) })
  } catch {
    // Ignore if session storage is temporarily unavailable
  }
}

export function loadTreeMeta(): Promise<TabTreeMap> {
  return loadSessionRecord<TabTreeMap>(STORAGE_KEYS.treeMeta)
}

export function saveTreeMeta(meta: TabTreeMap): Promise<void> {
  return saveSessionRecord(STORAGE_KEYS.treeMeta, meta)
}

/**
 * Fallback tabId -> savedPanelId map used on browsers like Vivaldi where
 * Chrome's native `chrome.tabGroups` API is unavailable or unsupported.
 */
export function loadVirtualGroupMap(): Promise<Record<number, string>> {
  return loadSessionRecord<Record<number, string>>(STORAGE_KEYS.virtualGroups)
}

export function saveVirtualGroupMap(map: Record<number, string>): Promise<void> {
  return saveSessionRecord(STORAGE_KEYS.virtualGroups, map)
}

/**
 * Batched initial state read (2 storage IPCs instead of 4).
 */
export async function loadInitialSidepanelState(): Promise<{
  settings: Settings
  savedPanels: SavedPanel[]
  treeMeta: TabTreeMap
  virtualGroups: Record<number, string>
}> {
  const [localRes, sessionRes] = await Promise.all([
    chrome.storage.local.get([STORAGE_KEYS.settings, STORAGE_KEYS.savedPanels]),
    chrome.storage.session
      .get([STORAGE_KEYS.treeMeta, STORAGE_KEYS.virtualGroups])
      .catch(() => ({}) as Record<string, unknown>),
  ])
  return {
    settings: normalizeSettings(localRes[STORAGE_KEYS.settings]),
    savedPanels: toArray<SavedPanel>(localRes[STORAGE_KEYS.savedPanels]),
    treeMeta: (sessionRes[STORAGE_KEYS.treeMeta] as TabTreeMap) ?? {},
    virtualGroups: (sessionRes[STORAGE_KEYS.virtualGroups] as Record<number, string>) ?? {},
  }
}

let cachedFaviconBase: string | null = null

/**
 * Chrome native /_favicon/ endpoint (MV3 `favicon` permission).
 * Zero storage bloat, instant, always fresh.
 */
export function getChromeFaviconUrl(pageUrl?: string, size = 32): string {
  if (!pageUrl || pageUrl.startsWith('chrome://') || pageUrl.startsWith('chrome-extension://')) {
    return ''
  }
  try {
    if (cachedFaviconBase === null) {
      cachedFaviconBase = chrome.runtime.getURL('/_favicon/')
    }
    return `${cachedFaviconBase}?pageUrl=${encodeURIComponent(pageUrl)}&size=${size}`
  } catch {
    return ''
  }
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export function uid(prefix = 'vb'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}
