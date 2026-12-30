import { createSoundPlayer } from './sound-player'

/** As `@rebroid/rfb` has them: the encoding a viewer lists to get sound as Opus, and QEMU's messages about sound. */
const opusAudio = 0x4f505553
const qemuMessage = 255
const operations = { end: 0, begin: 1, data: 2 } as const
const headBytes = 4
const dataHeadBytes = 8
const packetMicroseconds = 20_000

const format = { codec: 'opus', sampleRate: 48_000, numberOfChannels: 2 } as const

/** The parts of noVNC that it offers no option for. */
type Inside = {
  _rfbConnectionState: string
  _FBU: { rects: number }
  _sock: {
    rQwait: (what: string, bytes: number) => boolean
    rQpeekBytes: (bytes: number, copy?: boolean) => Uint8Array
    rQpeek8: () => number
    rQskipBytes: (bytes: number) => void
  }
  _normalMsg: () => boolean
  _sendEncodings: () => void
}
type Messages = { clientEncodings: (socket: unknown, encodings: number[]) => void }

/** Browsers have the decoder over HTTPS only, as they have the one for video. */
const canDecode = async () => {
  if (typeof AudioDecoder === 'undefined') return false
  try {
    return (await AudioDecoder.isConfigSupported(format)).supported === true
  } catch {
    return false
  }
}

/**
 * Plays a machine's sound from its console. noVNC knows nothing of it, so this lists the encoding for it and takes the
 * messages out before noVNC reads them. `onAvailable` says that the machine has sound, which it also learns while it is
 * muted. `rfb` is noVNC's, which only the screen imports. While muted, nothing more comes over the connection until it is turned on.
 */
export const attachConsoleSound = (
  rfb: object,
  { muted, onAvailable }: { muted: boolean; onAvailable: () => void }
) => {
  const inside = rfb as unknown as Inside
  const { messages } = rfb.constructor as unknown as { messages: Messages }
  const player = createSoundPlayer(muted)
  let live = true
  let supported = false
  let known = false
  let decoder: AudioDecoder | undefined
  let timestamp = 0

  const wanted = () => live && supported && (!muted || !known)

  const sendEncodings = inside._sendEncodings
  inside._sendEncodings = () => {
    if (!wanted()) {
      sendEncodings.call(rfb)
      return
    }
    const { clientEncodings } = messages
    messages.clientEncodings = (socket, encodings) => clientEncodings(socket, [...encodings, opusAudio])
    try {
      sendEncodings.call(rfb)
    } finally {
      messages.clientEncodings = clientEncodings
    }
  }
  const tell = () => {
    if (inside._rfbConnectionState === 'connected') inside._sendEncodings()
  }

  const stopDecoder = () => {
    if (decoder && decoder.state !== 'closed') decoder.close()
    decoder = undefined
  }
  const startDecoder = () => {
    const started = new AudioDecoder({
      output: samples => {
        player.play({
          sampleRate: samples.sampleRate,
          channels: samples.numberOfChannels,
          frames: samples.numberOfFrames,
          fill: (planeIndex, out) => samples.copyTo(out, { planeIndex, format: 'f32-planar' })
        })
        samples.close()
      },
      // It closed itself. The next packet starts another.
      error: () => {
        if (decoder === started) decoder = undefined
      }
    })
    started.configure(format)
    return started
  }

  const received = (operation: number, packet: Uint8Array) => {
    if (operation === operations.begin && !known) {
      known = true
      onAvailable()
      if (muted) tell()
    }
    if (operation !== operations.data || muted) return
    decoder ??= startDecoder()
    decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp, data: packet }))
    timestamp += packetMicroseconds
  }

  const normalMessage = inside._normalMsg
  inside._normalMsg = () => {
    const socket = inside._sock
    if (inside._FBU.rects > 0 || socket.rQpeek8() !== qemuMessage) return normalMessage.call(rfb)
    // It stays in noVNC's buffer until it is whole.
    if (socket.rQwait('sound', headBytes)) return false
    const operation = socket.rQpeekBytes(headBytes)[3]
    if (operation !== operations.data) {
      socket.rQskipBytes(headBytes)
      received(operation, new Uint8Array())
      return true
    }
    if (socket.rQwait('sound', dataHeadBytes)) return false
    const head = socket.rQpeekBytes(dataHeadBytes)
    const bytes = new DataView(head.buffer, head.byteOffset).getUint32(headBytes)
    if (socket.rQwait('sound', dataHeadBytes + bytes)) return false
    const message = socket.rQpeekBytes(dataHeadBytes + bytes)
    socket.rQskipBytes(dataHeadBytes + bytes)
    received(operation, message.subarray(dataHeadBytes))
    return true
  }

  void canDecode().then(can => {
    if (!can || !live) return
    supported = true
    tell()
  })

  return {
    setMuted: (next: boolean) => {
      if (next === muted) return
      muted = next
      player.setMuted(next)
      if (next) stopDecoder()
      tell()
    },
    stop: () => {
      live = false
      stopDecoder()
      player.close()
    }
  }
}
