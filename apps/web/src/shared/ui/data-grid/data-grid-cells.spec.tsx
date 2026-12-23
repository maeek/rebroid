import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DataGridTime } from './data-grid-cells'

describe('DataGridTime', () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date('2026-12-09T12:00:50Z'), toFake: ['Date'] }))
  afterEach(() => vi.useRealTimers())

  it.each([
    ['a time that the clock, which moves once a minute, has not reached yet', '2026-12-09T12:00:48Z', 'now'],
    ['the next minute', '2026-12-09T12:01:00Z', 'in 1 min.'],
    ['a time in the past', '2026-12-09T11:55:00Z', '5 min. ago']
  ])('describes %s', (_, value, text) => {
    render(<DataGridTime value={value} />)
    expect(screen.getByRole('time')).toHaveTextContent(text)
  })
})
