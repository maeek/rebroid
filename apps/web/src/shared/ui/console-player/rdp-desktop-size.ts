const min = { width: 640, height: 480 }
const max = { width: 3840, height: 2160 }

const side = (length: number, least: number, most: number) =>
  Math.min(most, Math.max(least, Math.floor(length / 2) * 2))

/** The desktop size to ask a guest for in a box of this size. Guests take even sizes only. */
export const rdpDesktopSize = ({ width, height }: { width: number; height: number }) => ({
  width: side(width, min.width, max.width),
  height: side(height, min.height, max.height)
})
