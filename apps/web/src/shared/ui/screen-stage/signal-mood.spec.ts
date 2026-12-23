import { describe, expect, it } from 'vitest'
import { easeLevel, signalRestAfterMs, type SignalMood } from './signal-mood'

describe('easeLevel', () => {
  it('lands in the same place at any frame rate', () => {
    let smooth = 0
    for (let frame = 0; frame < 30; frame++) smooth = easeLevel(smooth, 1, 0.5 / 30, 0.24)
    expect(easeLevel(0, 1, 0.5, 0.24)).toBeCloseTo(smooth, 6)
  })

  it('stays when no time passed', () => {
    expect(easeLevel(0.3, 1, 0, 0.24)).toBeCloseTo(0.3)
  })
})

describe('signalRestAfterMs', () => {
  it('keeps moving only while a picture is on its way or opens', () => {
    const endless = (Object.keys(signalRestAfterMs) as SignalMood[]).filter(
      mood => signalRestAfterMs[mood] === Infinity
    )
    expect(endless.toSorted()).toEqual(['live', 'tuning'])
  })
})
