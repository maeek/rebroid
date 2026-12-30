import { createSoundPlayer } from './sound-player'

const bytesPerSample = 2
const fullScale = 0x8000

type Wave = { type: 'wave'; sampleRate: number; channels: number; data: Uint8Array }
type Volume = { type: 'volume'; left: number; right: number }

const isPositiveInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0

/** A message of the IronRDP package's audio callback, which it types as `unknown`. Null for one that plays nothing. */
const audioMessage = (message: unknown): Wave | Volume | { type: 'close' } | null => {
  if (typeof message !== 'object' || message === null || !('type' in message)) return null
  const { type, sampleRate, channels, data, left, right } = message as Record<string, unknown>
  if (type === 'close') return { type }
  if (type === 'volume' && typeof left === 'number' && typeof right === 'number') return { type, left, right }
  if (type === 'wave' && isPositiveInteger(sampleRate) && isPositiveInteger(channels) && data instanceof Uint8Array)
    return { type, sampleRate, channels, data }
  return null
}

/** The guest's volume is a level as an ear hears it. */
const gainOf = ({ left, right }: Volume) => {
  const level = Math.min(1, Math.max(0, (left + right) / 2))
  return level * level
}

/** Plays the guest's sound, which is 16-bit PCM. */
export const createRdpAudio = (muted: boolean) => {
  const player = createSoundPlayer(muted)

  const play = ({ sampleRate, channels, data }: Wave) => {
    const samples = new DataView(data.buffer, data.byteOffset, data.byteLength)
    player.play({
      sampleRate,
      channels,
      frames: Math.floor(data.byteLength / bytesPerSample / channels),
      fill: (channel, out) => {
        for (let frame = 0; frame < out.length; frame += 1)
          out[frame] = samples.getInt16((frame * channels + channel) * bytesPerSample, true) / fullScale
      }
    })
  }

  return {
    message: (value: unknown) => {
      const message = audioMessage(value)
      if (message?.type === 'volume') player.setLevel(gainOf(message))
      if (message?.type === 'wave') play(message)
    },
    setMuted: player.setMuted,
    close: player.close
  }
}
