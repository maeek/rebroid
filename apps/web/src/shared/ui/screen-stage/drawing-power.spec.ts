import { beforeEach, describe, expect, it, vi } from 'vitest'

const load = () => import('./drawing-power')
let power: Awaited<ReturnType<typeof load>>

beforeEach(async () => {
  // What was measured lasts as long as the page.
  vi.resetModules()
  power = await load()
})

describe('fieldScale', () => {
  it('draws every pixel where drawing is quick', () => {
    expect(power.fieldScale(1, 1_500_000)).toBe(1)
  })

  it('draws fewer pixels to stay within its share of a frame', () => {
    const scale = power.fieldScale(24, 1_000_000)
    expect(scale).toBeCloseTo(Math.SQRT1_2)
    expect(24 * scale ** 2).toBeCloseTo(12)
  })

  it('holds still where even the fewest pixels take too long', () => {
    expect(power.fieldScale(300, 500_000)).toBe(0)
  })
})

describe('draw costs', () => {
  it('knows a held picture and the glyphs apart', () => {
    power.reportDrawCost('picture', 40)
    expect(power.knownDrawCost('picture')).toBe(40)
    expect(power.knownDrawCost('glyphs')).toBeNull()
  })
})

describe('emblems', () => {
  it('waits for the field to be measured, and loads one only where it is quick', async () => {
    const answer = vi.fn()
    const asked = power.canDrawEmblem().then(answer)
    power.reportDrawCost('picture', 1)
    await Promise.resolve()
    expect(answer).not.toHaveBeenCalled()
    power.reportDrawCost('glyphs', 10)
    await asked
    expect(answer).toHaveBeenCalledWith(true)
  })

  it('loads none on a slow browser', async () => {
    power.reportDrawCost('glyphs', 400)
    expect(await power.canDrawEmblem()).toBe(false)
  })

  it('loads no other once one took too long to draw', async () => {
    power.reportDrawCost('glyphs', 10)
    expect(power.admitsEmblem(5)).toBe(true)
    expect(power.admitsEmblem(35)).toBe(false)
    expect(await power.canDrawEmblem()).toBe(false)
  })
})
