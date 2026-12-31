import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createRdpAudio } from './rdp-audio'

class FakeSource extends EventTarget {
  buffer: { duration: number } | null = null
  start = vi.fn()
  stop = vi.fn()
  connect = vi.fn()
}

class FakeContext {
  static last: FakeContext | undefined
  static opened = 0
  currentTime = 10
  state = 'running'
  destination = {}
  gain = { value: 1 }
  sources: FakeSource[] = []
  buffers: Float32Array[][] = []
  close = vi.fn(async () => undefined)
  resume = vi.fn(async () => undefined)
  constructor() {
    FakeContext.last = this
    FakeContext.opened += 1
  }
  createGain() {
    return { gain: this.gain, connect: () => undefined }
  }
  createBuffer(channels: number, frames: number, sampleRate: number) {
    const data = Array.from({ length: channels }, () => new Float32Array(frames))
    this.buffers.push(data)
    return { duration: frames / sampleRate, getChannelData: (channel: number) => data[channel] }
  }
  createBufferSource() {
    const source = new FakeSource()
    this.sources.push(source)
    return source
  }
}

const context = () => FakeContext.last!

/** 100 ms of stereo silence. */
const wave = (data = new Uint8Array(4 * 800)) => ({ type: 'wave', sampleRate: 8000, channels: 2, data })

beforeEach(() => {
  FakeContext.last = undefined
  FakeContext.opened = 0
  vi.stubGlobal('AudioContext', FakeContext)
})

describe('createRdpAudio', () => {
  it('plays nothing while it is off, and stops at once', () => {
    const audio = createRdpAudio(true)
    audio.message(wave())
    expect(FakeContext.opened).toBe(0)
    audio.setMuted(false)
    audio.message(wave())
    audio.setMuted(true)
    expect(context().sources[0].stop).toHaveBeenCalled()
    audio.message(wave())
    expect(context().sources).toHaveLength(1)
  })

  it('follows the volume of the guest, also one that came before the sound', () => {
    const audio = createRdpAudio(false)
    audio.message({ type: 'volume', left: 0.5, right: 0.5 })
    audio.message(wave())
    expect(context().gain.value).toBeCloseTo(0.25)
    audio.message({ type: 'volume', left: 0, right: 0 })
    expect(context().gain.value).toBe(0)
  })

  it('plays on after the guest closed its stream and opened it again', () => {
    const audio = createRdpAudio(false)
    audio.message({ type: 'close' })
    audio.message(wave())
    audio.message({ type: 'close' })
    audio.message(wave())
    expect(context().sources).toHaveLength(2)
  })

  it('lets go of the sound device with the session', () => {
    const audio = createRdpAudio(false)
    audio.close()
    audio.message(wave())
    const opened = context()
    audio.close()
    expect(opened.close).toHaveBeenCalled()
    expect(opened.sources[0].stop).toHaveBeenCalled()
  })
})
