/** How the field is drawn: the share of its pixels in each direction, and the shortest time between two drawings. */
type Quality = { scale: number; paceMs: number }

/**
 * From everything to the least. Below half of its pixels the field looks broken, so after that it draws less often and
 * leaves the page time for its own work. It never stops: only reduced motion holds it still.
 */
const qualities: [Quality, ...Quality[]] = [
  { scale: 1, paceMs: 0 },
  { scale: 0.7, paceMs: 0 },
  { scale: 0.5, paceMs: 0 },
  { scale: 0.5, paceMs: 100 }
]
const fewestPixels = 2
/** Slower than 25 frames a second is seen as stutter. */
const slowFrameMs = 40
const framesPerLook = 12
/** A page that loads is slow for a moment. Only a field that stays slow gets less. */
const looksBeforeLess = 4

let level = 0
let tell: (quick: boolean) => void = () => undefined
const quick = new Promise<boolean>(resolve => {
  tell = resolve
})

const drawLess = (next: number) => {
  tell(false)
  if (next <= level || next >= qualities.length) return false
  level = next
  return true
}

/** The quality for every field of this page. */
export const fieldQuality = () => qualities[level] ?? qualities[0]

/** A browser without a graphics card draws on the processor, up to a hundred times slower. */
export const drawOnProcessor = () => drawLess(fewestPixels)

/** Resolves once it is known whether this browser draws fast enough for an emblem as well. */
export const canDrawEmblem = () => quick

/** Watches the frames of a field that moves, and has it draw less where they stay slow. */
export class FrameWatch {
  private frames: number[] = []
  private slowLooks = 0

  /** Takes the time since the last frame and says whether the quality has just changed. */
  passed(ms: number) {
    this.frames.push(ms)
    if (this.frames.length < framesPerLook) return false
    // The middle one, so that a single long frame does not count.
    const usual = this.frames.toSorted((a, b) => a - b)[framesPerLook / 2] ?? 0
    this.frames = []
    if (usual <= slowFrameMs) {
      this.slowLooks = 0
      tell(true)
      return false
    }
    this.slowLooks += 1
    if (this.slowLooks < looksBeforeLess) return false
    this.slowLooks = 0
    return drawLess(level + 1)
  }
}
