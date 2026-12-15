import { describe, expect, it } from 'vitest'
import { layoutStartupTimeline } from './startup-timeline'
import type { StartupPhase } from './startup-timings'

const step = (id: string, start: number, end: number): StartupPhase => ({ id, label: id, start, end, kind: 'step' })

describe('startup timeline layout', () => {
  it('puts parallel phases on separate lanes and sequential phases on one lane', () => {
    const timeline = layoutStartupTimeline([
      step('start', 0, 1_000),
      step('boot', 1_000, 21_000),
      step('network', 1_000, 4_000),
      // Log writes leave a few milliseconds between phases that follow each other.
      step('adb', 21_010, 25_000)
    ])!
    const lanes = Object.fromEntries(timeline.bars.map(bar => [bar.id, bar.lane]))
    expect(lanes).toEqual({ start: 0, boot: 0, network: 1, adb: 0 })
    expect(timeline.lanes).toBe(2)
    const boot = timeline.bars.find(bar => bar.id === 'boot')!
    expect(boot.left).toBeCloseTo(4)
    expect(boot.width).toBeCloseTo(80)
    expect(boot.share).toBeCloseTo(0.8)
  })
  it('emphasises the slowest step and grades the others by their share', () => {
    const timeline = layoutStartupTimeline([
      step('a', 0, 600),
      step('b', 600, 2_600),
      step('c', 2_600, 8_000),
      step('d', 8_000, 10_000)
    ])!
    expect(Object.fromEntries(timeline.bars.map(bar => [bar.id, bar.emphasis]))).toEqual({
      a: 'moderate',
      b: 'heavy',
      c: 'slowest',
      d: 'heavy'
    })
    expect(timeline.slowest?.id).toBe('c')
  })
  it('draws a long wait shorter so it cannot squash the startup steps', () => {
    const timeline = layoutStartupTimeline([
      step('boot', 0, 10_000),
      { id: 'viewer-wait', label: 'Before viewer opened', start: 10_000, end: 610_000, kind: 'wait' },
      step('viewer-stream', 610_000, 612_000)
    ])!
    const [boot, wait, stream] = timeline.bars
    expect(wait.compressed).toBe(true)
    expect(wait.emphasis).toBe('wait')
    expect(wait.width).toBeLessThanOrEqual(15.01)
    expect(boot.width).toBeGreaterThan(70)
    expect(stream.left + stream.width).toBeCloseTo(100)
    expect(timeline.totalMs).toBe(612_000)
    expect(timeline.activeMs).toBe(12_000)
    expect(timeline.slowest?.id).toBe('boot')
    // Real time maps evenly onto the axis only before the wait, so ticks stop there.
    expect(timeline.ticks.every(tick => tick.offsetMs < 10_000)).toBe(true)
  })
  it('spaces axis ticks so their labels do not collide', () => {
    const { ticks } = layoutStartupTimeline([step('boot', 0, 36_340)])!
    expect(ticks.map(tick => tick.offsetMs)).toEqual([10_000, 20_000])
  })
  it('has no layout without phases', () => {
    expect(layoutStartupTimeline([])).toBeUndefined()
  })
})
