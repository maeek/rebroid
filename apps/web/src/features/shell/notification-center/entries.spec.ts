import { describe, expect, it } from 'vitest'
import { endedEntries, groupByDay } from './entries'
import { job } from './testing/job'

const at = (date: string) => new Date(date).getTime()

describe('groupByDay', () => {
  const entry = (id: string, when: number) => ({ id, at: when })

  it('splits newest-first entries into today, yesterday and earlier', () => {
    const groups = groupByDay(
      [
        entry('a', at('2026-12-09T14:55:00')),
        entry('b', at('2026-12-09T00:00:00')),
        entry('c', at('2026-12-08T23:59:59')),
        entry('d', at('2026-12-08T00:00:00')),
        entry('e', at('2026-12-07T23:59:59'))
      ],
      at('2026-12-09T15:00:00')
    )
    expect(groups.map(group => [group.label, group.entries.map(({ id }) => id)])).toEqual([
      ['Today', ['a', 'b']],
      ['Yesterday', ['c', 'd']],
      ['Earlier', ['e']]
    ])
  })

  it('keeps one unlabelled group until the clock is known', () => {
    const entries = [entry('a', 1), entry('b', 2)]
    expect(groupByDay(entries, null)).toEqual([{ label: null, entries }])
  })
})

describe('endedEntries', () => {
  it('mixes notices and jobs by time, and counts only jobs that had trouble since the last look as new', () => {
    const seenAt = at('2026-12-29T10:00:30.000Z')
    const entries = endedEntries(
      [{ id: 'notice', title: 'Failed', tone: 'danger', createdAt: at('2026-12-29T10:01:30.000Z'), read: true }],
      [
        job({ id: 'late', state: 'failed', endedAt: '2026-12-29T10:02:00.000Z' }),
        job({ id: 'fine' }),
        job({ id: 'seen', state: 'partly', endedAt: '2026-12-29T10:00:00.000Z' })
      ],
      seenAt
    )
    expect(entries.map(({ id, unread }) => [id, unread])).toEqual([
      ['late', true],
      ['notice', false],
      ['fine', false],
      ['seen', false]
    ])
  })

  it('calls nothing new before this browser has looked once', () => {
    expect(endedEntries([], [job({ state: 'failed' })], null)[0].unread).toBe(false)
  })
})
