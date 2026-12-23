import { isMarkTile, markTiles, type MarkSubject, type MarkTile } from './mark-subject'

/** How long the mark takes to turn into a machine, and back. */
export const markSceneMs = 1150
export const markHomeMs = 460

type Point = { x: number; y: number }
export type MarkActor = MarkTile | 'cursor' | 'glyph'

/** Points are in the units of the drawing, which is 16 wide. */
const center: Point = { x: 8, y: 8 }
/** The tip of the cursor where it rests. */
const cursorTip: Point = { x: 8.75, y: 8.75 }
/** The middle of each tile. */
const tiles: Record<MarkTile, Point> = {
  android: { x: 4.36, y: 4.4 },
  linux: { x: 11.55, y: 4.5 },
  windows: { x: 4.44, y: 11.55 }
}
/**
 * How much a tile grows to fill the mark. The parts are laid out at that size and scaled down to rest, because a small
 * drawing that is scaled up is drawn again on the way and trembles.
 */
const fill = 2

const glide = 'cubic-bezier(0.45, 0, 0.2, 1)'
const expand = 'cubic-bezier(0.5, 0, 0.1, 1)'

/** When each thing happens, as a share of the scene. */
const beat = { arrive: 0.3, press: 0.42, release: 0.48, gone: 0.68 }

const share = (units: number) => `${((units * 100) / 16 / fill).toFixed(3)}%`

/** Scales around `from` and puts that point at `to`. The origin of a part is the corner of the mark. */
const place = (from: Point, to: Point, scale: number) =>
  `translate(${share(to.x - from.x * scale)}, ${share(to.y - from.y * scale)}) scale(${scale / fill})`

/** Where a part of the whole mark is. */
export const atHome = place(center, center, 1)

/** The tile under the cursor grows a little, and with the click it goes on to the middle and fills the mark. */
const chosenTile = (tile: MarkTile): Keyframe[] => {
  const home = tiles[tile]
  return [
    { offset: 0, transform: atHome },
    { offset: beat.arrive - 0.1, transform: atHome, easing: glide },
    { offset: beat.press, transform: place(home, home, 1.16), easing: expand },
    { offset: 1, transform: place(home, center, fill) }
  ]
}

const leavingTile = (tile: MarkTile): Keyframe[] => {
  const home = tiles[tile]
  return [
    { offset: 0, transform: atHome, opacity: 1 },
    { offset: beat.press, transform: atHome, opacity: 1, easing: glide },
    { offset: beat.gone, transform: place(home, home, 0.6), opacity: 0 },
    { offset: 1, transform: place(home, home, 0.6), opacity: 0 }
  ]
}

const cursor = (target: Point): Keyframe[] => [
  { offset: 0, transform: atHome, opacity: 1, easing: glide },
  { offset: beat.arrive, transform: place(cursorTip, target, 1), opacity: 1 },
  { offset: beat.press - 0.06, transform: place(cursorTip, target, 1), opacity: 1, easing: glide },
  { offset: beat.press, transform: place(cursorTip, target, 0.78), opacity: 1, easing: glide },
  { offset: beat.release + 0.02, transform: place(cursorTip, target, 1), opacity: 1, easing: glide },
  { offset: beat.gone, transform: place(cursorTip, target, 1), opacity: 0 },
  { offset: 1, transform: place(cursorTip, target, 1), opacity: 0 }
]

/** A machine without a tile grows out of the click. */
const glyph: Keyframe[] = [
  { offset: 0, transform: 'scale(0.3)', opacity: 0 },
  { offset: beat.press, transform: 'scale(0.3)', opacity: 0, easing: expand },
  { offset: 1, transform: 'scale(1)', opacity: 1 }
]

/** How the mark turns into a machine: its cursor goes to the tile and clicks it, and the tile takes over the mark. */
export const markScene = (subject: MarkSubject): Partial<Record<MarkActor, Keyframe[]>> => {
  const chosen = isMarkTile(subject) ? subject : null
  const scene: Partial<Record<MarkActor, Keyframe[]>> = { cursor: cursor(chosen ? tiles[chosen] : center) }
  for (const tile of markTiles) scene[tile] = tile === chosen ? chosenTile(tile) : leavingTile(tile)
  if (!chosen) scene.glyph = glyph
  return scene
}

/**
 * How a part goes home from where it is now. What can be seen moves there. What had gone is in its place already and
 * only has to appear, so the tile that filled the mark is all that moves.
 */
export const markHome = (actor: MarkActor, now: { transform: string; opacity: string }): Keyframe[] => {
  if (actor === 'glyph') {
    return [
      { offset: 0, transform: now.transform, opacity: now.opacity, easing: glide },
      { offset: 0.5, transform: 'scale(0.3)', opacity: 0 },
      { offset: 1, transform: 'scale(0.3)', opacity: 0 }
    ]
  }
  if (Number(now.opacity) > 0.05) {
    return [
      { offset: 0, transform: now.transform, opacity: now.opacity, easing: glide },
      { offset: 1, transform: atHome, opacity: 1 }
    ]
  }
  return [
    { offset: 0, transform: atHome, opacity: 0 },
    { offset: 0.3, transform: atHome, opacity: 1 },
    { offset: 1, transform: atHome, opacity: 1 }
  ]
}
