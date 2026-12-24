/** What the player starts with, and returns to when it fell behind, in seconds. It evens out the network. */
const leadSeconds = 0.1
/** Sound that waits longer than this trails the picture, so what is queued goes. */
const maxQueuedSeconds = 0.3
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

/** Plays the guest's sound: 16-bit PCM in pieces, one after the other, dropping what comes too late. */
export const createRdpAudio = (muted: boolean) => {
  let context: AudioContext | undefined
  let volume: GainNode | undefined
  let level = 1
  let playUntil = 0
  const playing = new Set<AudioBufferSourceNode>()

  const drop = () => {
    for (const source of playing) source.stop()
    playing.clear()
    playUntil = 0
  }

  const output = () => {
    if (!context || !volume) {
      context = new AudioContext()
      volume = context.createGain()
      volume.gain.value = level
      volume.connect(context.destination)
    }
    return { context, volume }
  }

  const play = ({ sampleRate, channels, data }: Wave) => {
    const frames = Math.floor(data.byteLength / bytesPerSample / channels)
    if (frames === 0) return
    const target = output()
    // The browser holds sound back until the person used the page, and its clock stands still until then.
    if (target.context.state === 'suspended') void target.context.resume().catch(() => undefined)
    const buffer = target.context.createBuffer(channels, frames, sampleRate)
    const samples = new DataView(data.buffer, data.byteOffset, data.byteLength)
    for (let channel = 0; channel < channels; channel += 1) {
      const out = buffer.getChannelData(channel)
      for (let frame = 0; frame < frames; frame += 1)
        out[frame] = samples.getInt16((frame * channels + channel) * bytesPerSample, true) / fullScale
    }
    const now = target.context.currentTime
    if (playUntil - now > maxQueuedSeconds) drop()
    if (playUntil <= now) playUntil = now + leadSeconds
    const source = target.context.createBufferSource()
    source.buffer = buffer
    source.connect(target.volume)
    source.addEventListener('ended', () => playing.delete(source))
    source.start(playUntil)
    playing.add(source)
    playUntil += buffer.duration
  }

  return {
    message: (value: unknown) => {
      const message = audioMessage(value)
      if (message?.type === 'volume') {
        level = gainOf(message)
        if (volume) volume.gain.value = level
      }
      if (message?.type === 'wave' && !muted) play(message)
    },
    setMuted: (next: boolean) => {
      muted = next
      if (muted) drop()
    },
    close: () => {
      drop()
      void context?.close().catch(() => undefined)
      context = undefined
      volume = undefined
    }
  }
}
