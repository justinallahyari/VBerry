import { describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { buildTabTree } from '@/shared/tree'
import TabTreeView from './TabTreeView.vue'

function makeTab(id: number, index: number, active = false): chrome.tabs.Tab {
  return {
    id,
    index,
    windowId: 1,
    active,
    pinned: false,
    highlighted: false,
    incognito: false,
    groupId: -1,
    title: `Tab ${id}`,
    url: `https://example.com/${id}`,
  }
}

function makeDragEvent(type: string, opts: { tabId?: number; clientY?: number } = {}): Event {
  const evt = new Event(type, { bubbles: true, cancelable: true }) as DragEvent
  const store = new Map<string, string>()
  if (opts.tabId !== undefined) store.set('text/vberry-tab-id', String(opts.tabId))
  Object.defineProperty(evt, 'dataTransfer', {
    value: {
      types: opts.tabId !== undefined ? ['text/vberry-tab-id'] : [],
      effectAllowed: 'all',
      dropEffect: 'none',
      setData: (k: string, v: string) => store.set(k, v),
      getData: (k: string) => store.get(k) ?? '',
    },
  })
  if (opts.clientY !== undefined) {
    Object.defineProperty(evt, 'clientY', { value: opts.clientY })
  }
  return evt
}

describe('TabTreeView drag & close UI', () => {
  it('hides New Tab button during drag, prevents dropping on descendants, and drops cleanly under last tab', async () => {
    const tabs = [makeTab(1, 0, true), makeTab(2, 1), makeTab(3, 2)]
    const nodes = buildTabTree(tabs, { 2: { parentId: 1 } }, 1)

    const onDropTab = vi.fn()
    const onClose = vi.fn()
    const onActivate = vi.fn()

    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      render: () =>
        h(TabTreeView, {
          nodes,
          activeTabId: 1,
          selectedIds: new Set([1, 2]),
          groupTitle: 'Ungrouped',
          onDropTab,
          onClose,
          onActivate,
        }),
    })
    app.mount(root)
    await nextTick()

    // New Tab button is visible initially
    expect(root.querySelector('.new-tab-row')).not.toBeNull()
    expect(root.querySelector('.tree-drop-tail')).toBeNull()

    // Clicking X on tab 2 emits close(2) without activating
    const closeBtns = root.querySelectorAll<HTMLButtonElement>('.close-btn')
    closeBtns[1].click()
    expect(onClose).toHaveBeenCalledWith(2)
    expect(onActivate).not.toHaveBeenCalled()

    // Start dragging Parent 1 -> New Tab button hides and drop tail appears on next tick
    const row1 = root.querySelector('[data-tab-id="1"]') as HTMLElement
    const row2 = root.querySelector('[data-tab-id="2"]') as HTMLElement
    const row3 = root.querySelector('[data-tab-id="3"]') as HTMLElement
    row1.dispatchEvent(makeDragEvent('dragstart', { tabId: 1 }))
    await new Promise(resolve => setTimeout(resolve, 0))
    await nextTick()

    expect(root.querySelector('.new-tab-row')).toBeNull()
    const tail = root.querySelector('.tree-drop-tail') as HTMLElement | null
    expect(tail).not.toBeNull()
    expect(row1.classList.contains('dragging')).toBe(true)
    expect(row2.classList.contains('dragging')).toBe(true)

    // Hovering child row 2 must NOT allow drop or show drop indicator
    const childOver = makeDragEvent('dragover', { tabId: 1, clientY: 10 })
    row2.dispatchEvent(childOver)
    await nextTick()
    expect(childOver.defaultPrevented).toBe(false)
    expect(row2.classList.contains('drop-after')).toBe(false)

    // Hovering bottom 28% of last tab 3 allows drop and emits dropTab(1, 3, 'after')
    row3.getBoundingClientRect = () => ({ top: 64, height: 32, bottom: 96 } as DOMRect)
    const lastOver = makeDragEvent('dragover', { tabId: 1, clientY: 92 })
    row3.dispatchEvent(lastOver)
    await nextTick()
    expect(lastOver.defaultPrevented).toBe(true)
    expect(row3.classList.contains('drop-after')).toBe(true)

    row3.dispatchEvent(makeDragEvent('drop', { tabId: 1 }))
    await nextTick()
    expect(onDropTab).toHaveBeenCalledWith(1, 3, 'after', [1, 2])

    // New Tab button reappears once drag completes
    expect(root.querySelector('.new-tab-row')).not.toBeNull()
    expect(root.querySelector('.tree-drop-tail')).toBeNull()

    // External cross-window drag dropped on .new-tab-row emits dropTab with external tabId
    onDropTab.mockClear()
    const newTabBtn = root.querySelector('.new-tab-row') as HTMLElement
    const extOver = makeDragEvent('dragover', { tabId: 99 })
    newTabBtn.dispatchEvent(extOver)
    await nextTick()
    expect(extOver.defaultPrevented).toBe(true)
    expect(newTabBtn.classList.contains('drop-end')).toBe(true)
    newTabBtn.dispatchEvent(makeDragEvent('drop', { tabId: 99 }))
    await nextTick()
    expect(onDropTab).toHaveBeenCalledWith(99, null, 'after', [99])

    app.unmount()
    root.remove()
  })
})
