/** What the player starts with, and returns to when it fell behind, in seconds. It evens out the network. */
const leadSeconds = 0.1
/** Sound that waits longer than this trails the picture, so what is queued goes. */
const maxQueuedSeconds = 0.3

export type SoundPiece = {
  sampleRate: number
  channels: number
  frames: number
  /** Writes the samples of a channel, from -1 to 1. */
  fill: (channel: number, samples: Float32Array<ArrayBuffer>) => void
}

/** Plays sound that comes in pieces, one after the other, dropping what comes too late. */
export const createSoundPlayer = (muted: boolean) => {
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

  return {
    play: ({ sampleRate, channels, frames, fill }: SoundPiece) => {
      if (muted || frames === 0) return
      const target = output()
      // The browser holds sound back until the person used the page, and its clock stands still until then.
      if (target.context.state === 'suspended') void target.context.resume().catch(() => undefined)
      const buffer = target.context.createBuffer(channels, frames, sampleRate)
      for (let channel = 0; channel < channels; channel += 1) fill(channel, buffer.getChannelData(channel))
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
    },
    /** From 0 to 1, as the samples are multiplied. */
    setLevel: (next: number) => {
      level = next
      if (volume) volume.gain.value = level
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
