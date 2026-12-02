export interface ActiveTabDrag {
  tabId: number
  tabIds: number[]
  windowId: number
}

const MIME_TAB_ID = 'text/vberry-tab-id'
const MIME_TAB_IDS = 'text/vberry-tab-ids'
const CHANNEL_NAME = 'vberry-tab-drag'

let activeDrag: ActiveTabDrag | null = null
let channel: BroadcastChannel | null = null
const endListeners = new Set<() => void>()

function getChannel(): BroadcastChannel | null {
  if (channel) return channel
  if (typeof BroadcastChannel === 'undefined') return null
  try {
    channel = new BroadcastChannel(CHANNEL_NAME)
    channel.addEventListener('message', ev => {
      const msg = ev.data as { type?: string; payload?: ActiveTabDrag } | null
      if (msg?.type === 'start' && msg.payload) {
        activeDrag = msg.payload
      } else if (msg?.type === 'end') {
        activeDrag = null
        for (const fn of endListeners) fn()
      }
    })
  } catch {
    channel = null
  }
  return channel
}

// Initialize listener eagerly so target windows receive cross-window drag starts immediately
getChannel()

export function onTabDragEnd(cb: () => void): () => void {
  endListeners.add(cb)
  return () => endListeners.delete(cb)
}

export function startTabDrag(e: DragEvent, payload: ActiveTabDrag, url?: string): void {
  activeDrag = payload
  if (e.dataTransfer) {
    e.dataTransfer.setData(MIME_TAB_ID, String(payload.tabId))
    e.dataTransfer.setData(MIME_TAB_IDS, JSON.stringify(payload.tabIds))
    if (url) e.dataTransfer.setData('text/plain', url)
    e.dataTransfer.effectAllowed = 'move'
  }
  getChannel()?.postMessage({ type: 'start', payload })
}

export function endTabDrag(): void {
  if (activeDrag === null) return
  activeDrag = null
  getChannel()?.postMessage({ type: 'end' })
}

export function getActiveTabDrag(): ActiveTabDrag | null {
  return activeDrag
}

export function isVBerryTabDrag(e: DragEvent, localDraggingId: number | null): boolean {
  return (
    localDraggingId !== null ||
    activeDrag !== null ||
    Boolean(e.dataTransfer?.types.includes(MIME_TAB_ID))
  )
}

export function readTabDragData(
  e: DragEvent,
  localDraggingId: number | null
): { tabId: number; tabIds: number[] } | null {
  const rawId = e.dataTransfer?.getData(MIME_TAB_ID)
  const parsedId = rawId ? Number(rawId) : (localDraggingId ?? activeDrag?.tabId ?? null)
  if (parsedId === null || !Number.isFinite(parsedId)) return null

  const rawIds = e.dataTransfer?.getData(MIME_TAB_IDS)
  if (rawIds) {
    try {
      const arr = JSON.parse(rawIds)
      if (Array.isArray(arr)) {
        const clean = arr.filter((x): x is number => typeof x === 'number' && Number.isFinite(x))
        if (clean.length) return { tabId: parsedId, tabIds: clean }
      }
    } catch {
      // Fallback below
    }
  }
  if (activeDrag && activeDrag.tabId === parsedId && activeDrag.tabIds.length) {
    return { tabId: parsedId, tabIds: [...activeDrag.tabIds] }
  }
  return { tabId: parsedId, tabIds: [parsedId] }
}
