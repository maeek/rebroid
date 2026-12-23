import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HeldPicture } from './held-picture'

const load = () => import('./signal-renderer')
type Renderer = InstanceType<Awaited<ReturnType<typeof load>>['SignalRenderer']>

let drawMs = 1
let draws = 0
let frames: FrameRequestCallback[] = []
let now = 0

const gl = new Proxy(
  {},
  {
    get: (_target, property) => {
      if (property === 'drawArrays')
        return () => {
          draws += 1
          now += drawMs
        }
      return () => ({})
    }
  }
)

const run = (count: number) => {
  for (let frame = 0; frame < count; frame++) {
    now += 16
    for (const callback of frames.splice(0)) callback(now)
  }
}

const open = async (still = false) => {
  const canvas = document.createElement('canvas')
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1000, 500))
  const onOpened = vi.fn()
  const { SignalRenderer } = await load()
  const renderer: Renderer = new SignalRenderer(canvas, { still, onOpened })
  renderer.setPicture(null)
  renderer.resize()
  renderer.setMood('tuning')
  return { canvas, onOpened, renderer }
}

const picture: HeldPicture = {
  image: document.createElement('canvas'),
  rect: { x: 0, y: 0, width: 1, height: 1 }
}

beforeEach(() => {
  // What was measured lasts as long as the page.
  vi.resetModules()
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  drawMs = 1
  draws = 0
  frames = []
  now = 0
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(gl as never)
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback))
  vi.stubGlobal('cancelAnimationFrame', () => (frames = []))
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('SignalRenderer', () => {
  it('draws every pixel and keeps moving where drawing is quick', async () => {
    const { canvas } = await open()
    run(10)
    expect(canvas.width).toBe(1000)
    expect(frames).toHaveLength(1)
  })

  it('draws fewer pixels where drawing is slow', async () => {
    drawMs = 16
    const { canvas } = await open()
    run(10)
    expect(canvas.width).toBeGreaterThanOrEqual(500)
    expect(canvas.width).toBeLessThan(1000)
    expect(frames).toHaveLength(1)
  })

  it('stops after two looks where drawing is far too slow, and then draws once for each mood', async () => {
    drawMs = 400
    const { renderer, onOpened } = await open()
    run(10)
    expect(frames).toEqual([])
    draws = 0
    renderer.setMood('lost')
    expect(draws).toBe(1)
    renderer.setMood('live')
    expect(onOpened).toHaveBeenCalled()
  })

  it('moves again once a picture that was too slow to soften is gone', async () => {
    const { renderer } = await open()
    run(10)
    drawMs = 400
    renderer.setPicture(picture)
    renderer.resize()
    run(10)
    expect(frames).toEqual([])
    renderer.setPicture(null)
    renderer.resize()
    expect(frames).toHaveLength(1)
  })

  it('lets go of the picture of a machine that was switched off once it is dark', async () => {
    const { renderer } = await open()
    renderer.setPicture(picture)
    renderer.setMood('asleep')
    const letGo = vi.spyOn(renderer, 'setPicture')
    run(60)
    expect(letGo).not.toHaveBeenCalled()
    run(60)
    expect(letGo).toHaveBeenCalledExactlyOnceWith(null)
  })

  it('clears onto a picture that arrives within half a second', async () => {
    const { renderer, onOpened } = await open()
    run(10)
    renderer.setPicture(picture, true)
    renderer.setMood('live')
    run(20)
    expect(onOpened).not.toHaveBeenCalled()
    run(20)
    expect(onOpened).toHaveBeenCalledTimes(1)
    expect(frames).toEqual([])
  })

  it('never moves under reduced motion', async () => {
    const { renderer, onOpened } = await open(true)
    expect(frames).toEqual([])
    renderer.setMood('live')
    expect(onOpened).toHaveBeenCalledTimes(1)
  })
})

describe('toneFromToken', () => {
  it('reads a theme token as red, green and blue', async () => {
    const { toneFromToken } = await load()
    expect(toneFromToken('0 100% 50%')).toEqual([1, 0, 0])
    expect(toneFromToken(' 120 100% 25%').map(channel => Number(channel.toFixed(3)))).toEqual([0, 0.5, 0])
  })
})
