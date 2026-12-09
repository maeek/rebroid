import { describe, expect, it } from 'vitest'
import { findLogMatches, highlightLine } from './log-search'

describe('log search', () => {
  it('finds case-insensitive matches per line', () => {
    const lines = [[{ content: 'Error and error' }], [{ content: 'fine' }]]
    expect(findLogMatches(lines, 'ERROR')).toEqual([
      { line: 0, start: 0, end: 5 },
      { line: 0, start: 10, end: 15 }
    ])
    expect(findLogMatches(lines, '')).toEqual([])
  })

  it('splits styled segments at match boundaries and keeps their style', () => {
    const red = { color: 'red' }
    const pieces = highlightLine(
      [{ content: 'disk ' }, { content: 'failed now', style: red }],
      [{ start: 3, end: 11, current: true }]
    )
    expect(pieces).toEqual([
      { content: 'dis' },
      { content: 'k ', match: 'current' },
      { content: 'failed', style: red, match: 'current' },
      { content: ' now', style: red }
    ])
  })
})
