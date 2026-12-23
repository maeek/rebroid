import { beforeEach, describe, expect, it, vi } from 'vitest'

const load = () => import('./drawing-power')
let power: Awaited<ReturnType<typeof load>>

beforeEach(async () => {
  // What was found out lasts as long as the page.
  vi.resetModules()
  power = await load()
})

/** How often the quality changed over this many frames. */
const pass = (watch: InstanceType<typeof power.FrameWatch>, frames: number, ms: number) =>
  Array.from({ length: frames }, () => watch.passed(ms)).filter(Boolean).length

describe('FrameWatch', () => {
  it('draws everything while frames come quickly', () => {
    expect(pass(new power.FrameWatch(), 600, 16)).toBe(0)
    expect(power.fieldQuality()).toEqual({ scale: 1, paceMs: 0 })
  })

  it('takes a page that is slow while it loads for what it is', () => {
    const watch = new power.FrameWatch()
    pass(watch, 30, 180)
    pass(watch, 200, 16)
    pass(watch, 30, 180)
    pass(watch, 200, 16)
    expect(power.fieldQuality().scale).toBe(1)
  })

  it('does not count single long frames', () => {
    const watch = new power.FrameWatch()
    for (let time = 0; time < 200; time++) pass(watch, 1, time % 4 ? 16 : 300)
    expect(power.fieldQuality().scale).toBe(1)
  })

  it('has a field that stays slow draw fewer pixels, and then less often', () => {
    const watch = new power.FrameWatch()
    expect(pass(watch, 48, 90)).toBe(1)
    expect(power.fieldQuality()).toEqual({ scale: 0.7, paceMs: 0 })
    expect(pass(watch, 2000, 90)).toBe(2)
    expect(power.fieldQuality()).toEqual({ scale: 0.5, paceMs: 100 })
  })
})

describe('canDrawEmblem', () => {
  it('waits for quick frames', async () => {
    const answer = vi.fn()
    const asked = power.canDrawEmblem().then(answer)
    const watch = new power.FrameWatch()
    pass(watch, 12, 180)
    await Promise.resolve()
    expect(answer).not.toHaveBeenCalled()
    pass(watch, 12, 16)
    await asked
    expect(answer).toHaveBeenCalledWith(true)
  })

  it('is refused where frames stay slow', async () => {
    pass(new power.FrameWatch(), 48, 90)
    expect(await power.canDrawEmblem()).toBe(false)
  })

  it('is refused without a graphics card, where the field starts with the fewest pixels', async () => {
    power.drawOnProcessor()
    expect(power.fieldQuality()).toEqual({ scale: 0.5, paceMs: 0 })
    expect(await power.canDrawEmblem()).toBe(false)
  })
})
