import { describe, expect, it } from 'vitest'
import { endedEntries } from './entries'
import { job } from './testing/job'

describe('endedEntries', () => {
  it('calls nothing new before this browser has looked once', () => {
    expect(endedEntries([], [job({ state: 'failed' })], null)[0].unread).toBe(false)
  })
})
