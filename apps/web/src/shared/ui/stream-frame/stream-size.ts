/** Sizes a container's screen can be held at, whatever the room on the page. `auto` follows that room. */
export const streamSizes = ['auto', '1280x720', '1920x1080', '2560x1440', '1024x768', '720x1280', '1080x1920'] as const
export type StreamSize = (typeof streamSizes)[number]

type Size = { width: number; height: number }

export const isStreamSize = (value: string | null): value is StreamSize => streamSizes.some(size => size === value)

/** The width and height of a fixed size, or null for the one that follows the page. */
export const fixedStreamSize = (size: StreamSize): Size | null => {
  if (size === 'auto') return null
  const [width, height] = size.split('x').map(Number)
  return { width, height }
}

/** A desktop's windows and text still fit on this many pixels, the short way. */
const leastShortSide = 720
/** What the page of a stream takes. */
const most: Size = { width: 7680, height: 4320 }

const even = (value: number, limit: number) => Math.min(Math.round(value / 2) * 2, limit)

/**
 * The size a phone gets while it follows the page: its own shape with enough pixels for a desktop, which the phone then
 * shows smaller. A frame of its true size would hold little more than a menu bar.
 */
export const phoneStreamSize = ({ width, height }: Size): Size | null => {
  const shortSide = Math.min(width, height)
  if (shortSide <= 0 || shortSide >= leastShortSide) return null
  const scale = leastShortSide / shortSide
  return { width: even(width * scale, most.width), height: even(height * scale, most.height) }
}
