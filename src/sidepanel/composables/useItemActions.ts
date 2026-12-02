import { computed, nextTick, ref, type Ref } from 'vue'
import type { SavedPanel } from '@/shared/types'
import {
  downloadTextFile,
  loadSavedPanels,
  loadSnapshots,
  loadVirtualGroupMap,
  recordRecentBookmark,
  saveSnapshots,
} from '@/shared/storage'
import { getTargetWindowId } from '@/shared/env'
import {
  pickNextGroupColor,
  requestRestoreSnapshot,
  restoreSnapshotGroup,
} from '@/shared/groups'
import {
  collectFolderUrls,
  confirmDeleteBookmark,
  isRootBookmarkFolder,
  normalizeBookmarkUrl,
  sortFolderBookmarks,
  type BookmarkFolderOption,
} from '@/shared/bookmarks'
import { snapshotToMarkdown } from '@/shared/sidebery-import'
import type { BookmarkModalState } from '../components/BookmarkModal.vue'
import type { ItemMenuState } from '../components/SidePanelMenus.vue'
import type BookmarksView from '../components/BookmarksView.vue'
import type HistoryView from '../components/HistoryView.vue'
import type SnapshotsView from '../components/SnapshotsView.vue'
import type UnifiedSearchView from '../components/UnifiedSearchView.vue'
import type { useChromeWindow } from './useChromeWindow'

export function useItemActions(ctx: {
  win: ReturnType<typeof useChromeWindow>
  isPopup: boolean
  searchQuery: Ref<string>
  searchCursor: Ref<number>
  itemMenu: Ref<ItemMenuState | null>
  closeMenus: () => void
  bookmarksViewRef: Ref<InstanceType<typeof BookmarksView> | null>
  historyViewRef: Ref<InstanceType<typeof HistoryView> | null>
  snapshotsViewRef: Ref<InstanceType<typeof SnapshotsView> | null>
  unifiedSearchViewRef: Ref<InstanceType<typeof UnifiedSearchView> | null>
}) {
  const {
    win,
    isPopup,
    searchQuery,
    searchCursor,
    itemMenu,
    closeMenus,
    bookmarksViewRef,
    historyViewRef,
    snapshotsViewRef,
    unifiedSearchViewRef,
  } = ctx

  const bookmarkModal = ref<BookmarkModalState | null>(null)
  const bookmarkModalFolders = ref<BookmarkFolderOption[]>([])

  const activeTabForBookmark = computed(() => {
    const t =
      (win.activeTabId.value !== null
        ? win.tabs.value.find(tab => tab.id === win.activeTabId.value)
        : undefined) ?? win.tabs.value.find(tab => tab.active)
    const url = t?.url || t?.pendingUrl
    if (!t || !url) return null
    return { title: t.title || url, url }
  })

  function openAddBookmarkModal(parentId?: string, index?: number) {
    bookmarkModalFolders.value = bookmarksViewRef.value?.getFolders() ?? []
    bookmarkModal.value = {
      mode: 'add-bookmark',
      title: '',
      url: '',
      parentId: parentId || bookmarksViewRef.value?.getDefaultFolderId() || '1',
      index,
      focusField: 'title',
    }
  }

  function openAddFolderModal(parentId?: string) {
    bookmarkModalFolders.value = bookmarksViewRef.value?.getFolders() ?? []
    bookmarkModal.value = {
      mode: 'add-folder',
      title: '',
      url: '',
      parentId: parentId || bookmarksViewRef.value?.getDefaultFolderId() || '1',
      focusField: 'title',
    }
  }

  function openEditBookmarkModal(
    node: chrome.bookmarks.BookmarkTreeNode,
    focusField: 'title' | 'parent' = 'title'
  ) {
    if (isRootBookmarkFolder(node)) return
    const isFolder = !node.url
    const fallbackParent = bookmarksViewRef.value?.getDefaultFolderId() || '1'
    bookmarkModalFolders.value =
      bookmarksViewRef.value?.getFolders(isFolder ? node.id : undefined) ?? []
    bookmarkModal.value = {
      mode: isFolder ? 'edit-folder' : 'edit-bookmark',
      nodeId: node.id,
      originalParentId: node.parentId || fallbackParent,
      title: node.title || '',
      url: node.url || '',
      parentId: node.parentId || fallbackParent,
      focusField,
    }
  }

  async function bookmarkActiveTabInFolder(parentId?: string) {
    const active = activeTabForBookmark.value
    const resolvedParent = parentId || bookmarksViewRef.value?.getDefaultFolderId() || '1'
    if (!active?.url) {
      openAddBookmarkModal(resolvedParent)
      return
    }
    await chrome.bookmarks
      .create({
        parentId: resolvedParent,
        title: active.title || active.url,
        url: active.url,
      })
      .catch(() => {})
    bookmarksViewRef.value?.expandFolder(resolvedParent)
  }

  async function submitBookmarkModal() {
    const m = bookmarkModal.value
    if (!m) return
    const title = m.title.trim()
    if (!title) return

    if (m.mode === 'add-bookmark') {
      const url = normalizeBookmarkUrl(m.url)
      if (!url) return
      await chrome.bookmarks
        .create({
          parentId: m.parentId,
          title,
          url,
          ...(m.index !== undefined ? { index: m.index } : {}),
        })
        .catch(() => {})
      bookmarksViewRef.value?.expandFolder(m.parentId)
    } else if (m.mode === 'add-folder') {
      await chrome.bookmarks.create({ parentId: m.parentId, title }).catch(() => {})
      bookmarksViewRef.value?.expandFolder(m.parentId)
    } else if (m.mode === 'edit-bookmark' && m.nodeId) {
      const url = normalizeBookmarkUrl(m.url)
      if (!url) return
      await chrome.bookmarks.update(m.nodeId, { title, url }).catch(() => {})
      if (m.parentId && m.parentId !== m.originalParentId) {
        await chrome.bookmarks.move(m.nodeId, { parentId: m.parentId }).catch(() => {})
        bookmarksViewRef.value?.expandFolder(m.parentId)
      }
    } else if (m.mode === 'edit-folder' && m.nodeId) {
      await chrome.bookmarks.update(m.nodeId, { title }).catch(() => {})
      if (m.parentId && m.parentId !== m.originalParentId) {
        await chrome.bookmarks.move(m.nodeId, { parentId: m.parentId }).catch(() => {})
        bookmarksViewRef.value?.expandFolder(m.parentId)
      }
    }

    bookmarkModal.value = null
  }

  async function itemMenuAction(action: string, target?: number | SavedPanel) {
    const menu = itemMenu.value
    closeMenus()
    if (!menu) return

    const url =
      menu.kind === 'bookmark'
        ? menu.node.url
        : menu.kind === 'history'
          ? menu.item.url
          : menu.kind === 'session'
            ? menu.session.tab?.url
            : menu.kind === 'snapshot-tab'
              ? menu.tab.url
              : undefined

    switch (action) {
      case 'open':
        if (url) {
          if (menu.kind === 'bookmark') await recordRecentBookmark(url)
          await win.openNewTabInActiveView(url, false)
          if (isPopup) window.close()
        }
        return
      case 'open-bg':
        if (url) {
          if (menu.kind === 'bookmark') await recordRecentBookmark(url)
          await win.openNewTabInActiveView(url, true)
        }
        return
      case 'open-in-group':
        if (url && target !== undefined) {
          if (menu.kind === 'bookmark') await recordRecentBookmark(url)
          await win.openUrlInSpecificTarget(url, target, false)
          if (isPopup) window.close()
        }
        return
      case 'copy-url':
        if (url) await navigator.clipboard?.writeText(url).catch(() => {})
        return
      case 'open-folder-tabs':
        if (menu.kind === 'bookmark') {
          for (const u of collectFolderUrls(menu.node)) await win.openNewTabInActiveView(u, true)
        }
        return
      case 'open-folder-group':
        if (menu.kind === 'bookmark') {
          const urls = collectFolderUrls(menu.node)
          if (!urls.length) return
          if (win.windowId.value < 0) win.windowId.value = await getTargetWindowId()
          if (win.windowId.value < 0) return
          const color = pickNextGroupColor([
            ...win.groups.value.map(g => g.color),
            ...win.savedPanels.value.map(p => p.color),
          ])
          await restoreSnapshotGroup(
            {
              id: menu.node.id,
              title: menu.node.title || 'Bookmarks',
              color,
              tabs: urls.map(u => ({ url: u, title: u, level: 0 })),
            },
            win.windowId.value
          )
          win.savedPanels.value = await loadSavedPanels()
          win.virtualGroupMap.value = await loadVirtualGroupMap()
          await win.refreshChromeState()
        }
        return
      case 'edit-bookmark':
        if (menu.kind === 'bookmark') openEditBookmarkModal(menu.node, 'title')
        return
      case 'move-bookmark':
        if (menu.kind === 'bookmark') openEditBookmarkModal(menu.node, 'parent')
        return
      case 'add-bookmark-below':
        if (menu.kind === 'bookmark') {
          openAddBookmarkModal(
            menu.node.parentId,
            menu.node.index !== undefined ? menu.node.index + 1 : undefined
          )
        }
        return
      case 'reveal-bookmark':
        if (menu.kind === 'bookmark') {
          searchQuery.value = ''
          searchCursor.value = -1
          await nextTick()
          await bookmarksViewRef.value?.revealBookmark(menu.node.id)
        }
        return
      case 'add-bookmark-in-folder':
        if (menu.kind === 'bookmark') openAddBookmarkModal(menu.node.id)
        return
      case 'bookmark-active-in-folder':
        if (menu.kind === 'bookmark') await bookmarkActiveTabInFolder(menu.node.id)
        return
      case 'add-subfolder':
        if (menu.kind === 'bookmark') openAddFolderModal(menu.node.id)
        return
      case 'sort-folder-title':
        if (menu.kind === 'bookmark') await sortFolderBookmarks(menu.node.id, 'title')
        return
      case 'sort-folder-url':
        if (menu.kind === 'bookmark') await sortFolderBookmarks(menu.node.id, 'url')
        return
      case 'edit-folder':
        if (menu.kind === 'bookmark') openEditBookmarkModal(menu.node, 'title')
        return
      case 'add-bookmark-root':
        openAddBookmarkModal()
        return
      case 'bookmark-active-root':
        await bookmarkActiveTabInFolder()
        return
      case 'add-folder-root':
        openAddFolderModal()
        return
      case 'expand-all-folders':
        bookmarksViewRef.value?.expandAll()
        return
      case 'collapse-all-folders':
        bookmarksViewRef.value?.collapseAll()
        return
      case 'delete-bookmark':
        if (menu.kind === 'bookmark') await confirmDeleteBookmark(menu.node)
        return
      case 'delete-history':
        if (menu.kind === 'history' && menu.item.url) {
          await chrome.history.deleteUrl({ url: menu.item.url }).catch(() => {})
          await historyViewRef.value?.reload()
          await unifiedSearchViewRef.value?.reload()
        }
        return
      case 'restore-session':
        if (menu.kind === 'session') {
          const sid = menu.session.tab?.sessionId || menu.session.window?.sessionId
          if (sid) {
            await chrome.sessions.restore(sid).catch(() => {})
            await historyViewRef.value?.reload()
          }
        }
        return
      case 'snap-restore-new':
        if (menu.kind === 'snapshot') await requestRestoreSnapshot(menu.snapshot, true)
        return
      case 'snap-restore-here':
        if (menu.kind === 'snapshot') await requestRestoreSnapshot(menu.snapshot, false)
        return
      case 'snap-export-md':
        if (menu.kind === 'snapshot') {
          downloadTextFile(
            `vberry-snapshot-${menu.snapshot.id}.md`,
            snapshotToMarkdown(menu.snapshot),
            'text/markdown'
          )
        }
        return
      case 'snap-delete':
        if (menu.kind === 'snapshot') {
          const all = await loadSnapshots()
          await saveSnapshots(all.filter(s => s.id !== menu.snapshot.id))
          await snapshotsViewRef.value?.reload()
        }
        return
      case 'snap-restore-window-new':
      case 'snap-restore-window-here':
        if (menu.kind === 'snapshot-window') {
          await requestRestoreSnapshot(
            { id: `win_${Date.now()}`, time: Date.now(), windows: [menu.window] },
            action === 'snap-restore-window-new'
          )
        }
        return
      case 'snap-restore-group':
        if (menu.kind === 'snapshot-group') {
          if (win.windowId.value < 0) win.windowId.value = await getTargetWindowId()
          if (win.windowId.value >= 0) await restoreSnapshotGroup(menu.group, win.windowId.value)
        }
        return
    }
  }

  return {
    bookmarkModal,
    bookmarkModalFolders,
    activeTabForBookmark,
    openAddBookmarkModal,
    openAddFolderModal,
    openEditBookmarkModal,
    bookmarkActiveTabInFolder,
    submitBookmarkModal,
    itemMenuAction,
  }
}
