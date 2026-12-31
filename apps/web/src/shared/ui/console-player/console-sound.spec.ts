import { beforeEach, describe, expect, it, vi } from 'vitest'
import { encodeQemuAudioFromServer, encoding } from './console-socket.test-support'
import { attachConsoleSound } from './console-sound'

const played = vi.hoisted(() => ({ pieces: 0, muted: [] as boolean[], closed: 0 }))
vi.mock('./sound-player', () => ({
  createSoundPlayer: () => ({
    play: () => (played.pieces += 1),
    setMuted: (muted: boolean) => played.muted.push(muted),
    setLevel: () => undefined,
    close: () => (played.closed += 1)
  })
}))

class FakeDecoder {
  static supported = true
  static packets: Uint8Array[] = []
  static isConfigSupported = async () => ({ supported: FakeDecoder.supported })
  state = 'configured'
  constructor(readonly init: { output: (samples: unknown) => void; error: () => void }) {}
  configure() {}
  decode(chunk: { data: Uint8Array }) {
    FakeDecoder.packets.push(chunk.data)
    this.init.output({ sampleRate: 48_000, numberOfChannels: 2, numberOfFrames: 960, close: () => undefined })
  }
  close() {
    this.state = 'closed'
  }
}

/** What `attachConsoleSound` uses of noVNC, with the messages of the server in `buffer`. */
class FakeRfb {
  static messages = { clientEncodings: (socket: FakeRfb, list: number[]) => void socket.listed.push(list) }
  _rfbConnectionState = 'connected'
  _FBU = { rects: 0 }
  buffer = Buffer.alloc(0)
  /** The types of the messages that noVNC itself got. */
  passed: number[] = []
  listed: number[][] = []
  _sock = {
    rQwait: (_what: string, bytes: number) => this.buffer.length < bytes,
    rQpeekBytes: (bytes: number) => new Uint8Array(this.buffer.subarray(0, bytes)),
    rQpeek8: () => this.buffer[0],
    rQskipBytes: (bytes: number) => {
      this.buffer = this.buffer.subarray(bytes)
    }
  }
  _normalMsg() {
    this.passed.push(this.buffer[0])
    this._sock.rQskipBytes(1)
    return true
  }
  _sendEncodings() {
    FakeRfb.messages.clientEncodings(this, [0])
  }
  receive(...parts: Buffer[]) {
    this.buffer = Buffer.concat([this.buffer, ...parts])
    while (this.buffer.length > 0 && this._normalMsg());
  }
}

const begin = encodeQemuAudioFromServer('begin')
const packet = (byte: number) => encodeQemuAudioFromServer('data', Buffer.from([byte, byte]))
const bell = Buffer.from([2])

const attach = async (muted = false) => {
  const rfb = new FakeRfb()
  const onAvailable = vi.fn()
  const sound = attachConsoleSound(rfb, { muted, onAvailable })
  await new Promise(resolve => setTimeout(resolve, 0))
  return { rfb, sound, onAvailable }
}

beforeEach(() => {
  Object.assign(played, { pieces: 0, muted: [], closed: 0 })
  FakeDecoder.supported = true
  FakeDecoder.packets = []
  vi.stubGlobal('AudioDecoder', FakeDecoder)
  vi.stubGlobal(
    'EncodedAudioChunk',
    class {
      data: Uint8Array
      constructor(init: { data: Uint8Array }) {
        this.data = init.data
      }
    }
  )
})

describe('attachConsoleSound', () => {
  it('asks for sound with the number that the relay knows, and plays what comes', async () => {
    const { rfb, onAvailable } = await attach()
    expect(rfb.listed).toEqual([[0, encoding.opusAudio]])
    rfb.receive(begin, bell, packet(7), bell)
    expect(onAvailable).toHaveBeenCalledTimes(1)
    expect(FakeDecoder.packets.map(data => [...data])).toEqual([[7, 7]])
    expect(played.pieces).toBe(1)
    expect(rfb.passed).toEqual([2, 2])
  })

  it('learns that there is sound while it is muted, and then has none sent', async () => {
    const { rfb, sound, onAvailable } = await attach(true)
    rfb.receive(begin, packet(1))
    expect(onAvailable).toHaveBeenCalledTimes(1)
    expect(FakeDecoder.packets).toEqual([])
    sound.setMuted(false)
    expect(rfb.listed).toEqual([[0, encoding.opusAudio], [0], [0, encoding.opusAudio]])
    rfb.receive(begin, packet(2))
    expect(onAvailable).toHaveBeenCalledTimes(1)
    expect(played.pieces).toBe(1)
    sound.setMuted(true)
    expect(rfb.listed.at(-1)).toEqual([0])
  })
})
