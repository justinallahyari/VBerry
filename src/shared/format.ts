import { getChromeFaviconUrl } from './storage'

export function shortHost(rawUrl?: string): string {
  if (!rawUrl) return ''
  try {
    const u = new URL(rawUrl)
    return u.protocol === 'http:' || u.protocol === 'https:'
      ? u.hostname.replace(/^www\./, '')
      : ''
  } catch {
    return ''
  }
}

export function formatClockTime(ms?: number): string {
  if (!ms) return ''
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

export function formatRelativeDateTime(ts: number): string {
  const d = new Date(ts)
  const now = new Date()
  const timeStr = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  if (d.toDateString() === now.toDateString()) return `Today, ${timeStr}`
  const yest = new Date(now)
  yest.setDate(now.getDate() - 1)
  if (d.toDateString() === yest.toDateString()) return `Yesterday, ${timeStr}`
  return `${d.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: d.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
  })}, ${timeStr}`
}

export function getTabFaviconUrl(tab: chrome.tabs.Tab, size = 32): string {
  return getChromeFaviconUrl(tab.url || tab.pendingUrl, size) || tab.favIconUrl || ''
}
