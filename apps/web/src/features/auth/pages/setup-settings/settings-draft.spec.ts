import { expect, it } from 'vitest'
import { isSameClock } from './settings-draft'

it('compares the clocks of two zones and not their names', () => {
  expect(isSameClock('Europe/Warsaw', 'Europe/Berlin')).toBe(true)
  expect(isSameClock('Europe/London', 'UTC')).toBe(false)
  expect(isSameClock('Not/AZone', 'UTC')).toBe(true)
})
