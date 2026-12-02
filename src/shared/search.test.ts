import { describe, expect, it } from 'vitest'
import {
  historyStartTime,
  rankBookmarkResults,
  rankHistoryResults,
  rankSearchItems,
  scoreSearchMatch,
} from './search'

describe('Search Ranking & History Range', () => {
  it('ranks exact / prefix / domain matches above loose URL matches', () => {
    const items = [
      { id: 1, title: 'Random article', url: 'https://blog.example.com/about-github-actions' },
      { id: 2, title: 'GitHub', url: 'https://github.com/' },
      { id: 3, title: 'GitHub Pull Requests', url: 'https://github.com/pulls' },
    ]
    const ranked = rankSearchItems(items, 'github', i => i)
    expect(ranked.map(i => i.id)).toEqual([2, 3, 1])
  })

  it('supports multi-word token matching', () => {
    expect(scoreSearchMatch('git pull', 'GitHub Pull Requests', 'https://github.com/pulls')).toBeGreaterThan(0)
    expect(scoreSearchMatch('git nope', 'GitHub Pull Requests', 'https://github.com/pulls')).toBe(0)
  })

  it('computes history startTime from days (0 = all time)', () => {
    const now = 1_700_000_000_000
    expect(historyStartTime(0, now)).toBe(0)
    expect(historyStartTime(7, now)).toBe(now - 7 * 86_400_000)
    expect(historyStartTime(1, now)).toBe(now - 86_400_000)
  })

  it('filters out bookmark folders and breaks ties by recency/visits', () => {
    const bms = [
      { id: 'f1', title: 'Docs Folder' },
      { id: 'b1', title: 'Docs', url: 'https://docs.example.com/a', dateAdded: 100 },
      { id: 'b2', title: 'Docs', url: 'https://docs.example.com/b', dateAdded: 200 },
    ]
    expect(rankBookmarkResults(bms, 'docs').map(b => b.id)).toEqual(['b2', 'b1'])

    const hist = [
      { id: 'h1', title: 'Docs', url: 'https://docs.example.com/a', visitCount: 2, lastVisitTime: 100 },
      { id: 'h2', title: 'Docs', url: 'https://docs.example.com/b', visitCount: 10, lastVisitTime: 50 },
    ]
    expect(rankHistoryResults(hist, 'docs').map(h => h.id)).toEqual(['h2', 'h1'])
  })
})
