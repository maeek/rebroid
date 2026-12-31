import { describe, expect, it } from 'vitest'
import { layoutStartupTimeline } from './startup-timeline'
import type { StartupPhase } from './startup-timings'

const step = (id: string, start: number, end: number): StartupPhase => ({ id, start, end, kind: 'step' })

describe('startup timeline layout', () => {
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
  it('spaces axis ticks so their labels do not collide', () => {
    const { ticks } = layoutStartupTimeline([step('boot', 0, 36_340)])!
    expect(ticks.map(tick => tick.offsetMs)).toEqual([10_000, 20_000])
  })
})
