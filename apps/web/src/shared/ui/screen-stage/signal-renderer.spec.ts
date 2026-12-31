import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { HeldPicture } from './held-picture'

const load = () => import('./signal-renderer')
type Renderer = InstanceType<Awaited<ReturnType<typeof load>>['SignalRenderer']>

let frameMs = 16
let draws = 0
let frames: FrameRequestCallback[] = []
let now = 0
let cell = 0

const gl = new Proxy(
  {},
  {
    get: (_target, property) => {
      if (property === 'drawArrays')
        return () => {
          draws += 1
        }
      // A uniform is known by its name here.
      if (property === 'getUniformLocation') return (_program: unknown, name: string) => name
      if (property === 'uniform1f')
        return (name: string, value: number) => {
          if (name === 'uCell') cell = value
        }
      return () => ({})
    }
  }
)

const run = (count: number) => {
  for (let frame = 0; frame < count; frame++) {
    now += frameMs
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
  frameMs = 16
  draws = 0
  frames = []
  now = 0
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(gl as never)
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback))
  vi.stubGlobal('cancelAnimationFrame', () => (frames = []))
})

describe('SignalRenderer', () => {
  it('keeps the glyphs about as large on the page with fewer pixels', async () => {
    const { canvas } = await open()
    expect(cell).toBe(16)
    frameMs = 80
    run(52)
    expect(canvas.width).toBe(700)
    expect(Number.isInteger(cell)).toBe(true)
    expect(Math.abs((cell * 1000) / canvas.width - 16)).toBeLessThan(2)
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
    run(2)
    expect(frames).toEqual([])
    draws = 0
    renderer.setMood('lost')
    // Again in the next two frames, or Safari would go on showing the last mood.
    run(10)
    expect(draws).toBe(3)
    renderer.setMood('live')
    expect(onOpened).toHaveBeenCalledTimes(1)
  })
})
