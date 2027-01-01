import { expect, it } from 'vitest'
import { coarserHistory } from './coarser-history'

const minute = (value: number) => Date.parse('2026-01-01T00:00:00Z') / 1_000 + value * 60
const measured = {
  from: '2026-01-01T00:00:00.000Z',
  to: '2026-01-01T00:06:00.000Z',
  bucketSeconds: 60,
  // Nothing was measured in the minutes 2 and 3.
  at: [0, 1, 4, 5].map(minute),
  history: { cpuPercent: [10, 20.5, null, 40], memoryBytes: [1_000, 1_001, null, null] }
}

it('averages neighbouring points, and adds none for a time without a measurement', () => {
  expect(coarserHistory(measured, 3)).toEqual({
    ...measured,
    bucketSeconds: 120,
    at: [minute(0), minute(4)],
    history: { cpuPercent: [15.25, 40], memoryBytes: [1_001, null] }
  })
  expect(coarserHistory(measured, 6)).toBe(measured)
})
