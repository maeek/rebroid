/** What one draw of the field may take. The rest of a frame belongs to the page. */
const drawBudgetMs = 12
/** Below this share of its pixels in each direction the field looks broken, and a still picture looks better. */
const lowestScale = 0.5
/** Above this an emblem is not worth loading: it has fewer pixels than the field, but each of them is lit. */
const emblemMsPerMegapixel = 30
const emblemBudgetMs = 16

/** A held picture has to be softened as well, which takes several times as long as the glyphs alone. */
export type FieldKind = 'glyphs' | 'picture'

const known: Record<FieldKind, number | null> = { glyphs: null, picture: null }
let emblems = true
let tell: (msPerMegapixel: number) => void = () => undefined
const measured = new Promise<number>(resolve => {
  tell = resolve
})

/**
 * How long this browser takes to draw a million pixels of the field, once one was measured. A browser without a
 * graphics card still offers WebGL, but draws it on the processor, up to a hundred times slower.
 */
export const knownDrawCost = (kind: FieldKind) => known[kind]

export const reportDrawCost = (kind: FieldKind, msPerMegapixel: number) => {
  known[kind] = msPerMegapixel
  if (kind === 'glyphs') tell(msPerMegapixel)
}

/** The share of its pixels the field draws in each direction to stay smooth, or 0 when it had better not move. */
export const fieldScale = (msPerMegapixel: number, pixels: number) => {
  const drawMs = (msPerMegapixel * pixels) / 1e6
  const scale = Math.min(1, Math.sqrt(drawBudgetMs / Math.max(drawMs, 0.001)))
  return scale < lowestScale ? 0 : scale
}

/** Resolves once the field knows whether this browser draws fast enough for an emblem. */
export const canDrawEmblem = () => measured.then(cost => emblems && cost <= emblemMsPerMegapixel)

/** Whether an emblem that took this long to draw may move. Once one may not, no other is loaded. */
export const admitsEmblem = (drawMs: number) => {
  if (drawMs > emblemBudgetMs) emblems = false
  return emblems
}

/**
 * Times a draw. Reading a pixel back waits for the drawing itself, so a page that is busy meanwhile does not count.
 */
export const timeDraw = (gl: WebGL2RenderingContext, draw: () => void) => {
  const from = performance.now()
  draw()
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
  return performance.now() - from
}
