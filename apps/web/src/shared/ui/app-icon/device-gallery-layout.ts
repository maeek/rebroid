/**
 * Device gallery layout. As many phones stand in a row as fit, and they grow until the row is full, so a gallery never
 * ends in a gap of its own. Every screen is about as tall as a phone and keeps its real shape. A landscape screen takes
 * whole columns, three on most widths, so the phones beside and below it stay in line.
 *
 * The sizes mirror `app-gallery-grid.module.css`, which lays out the same tiles without JavaScript.
 */

const portraitPhoneRatio = 9 / 19
/** Tiles have 0.375rem of padding on each side. */
const tilePaddingRem = 0.75
/** Below this a gallery holds two phones, and from it three. */
const threeColumnsRem = 19
/** From here on a fourth phone fits, and a landscape screen no longer takes a whole row. */
const fourColumnsRem = 31.25
/** From four columns up, a column with its gap is at least this wide. */
const columnStepRem = 9
/** Name (up to two lines), detail line and spacing below the frame, before a tile is measured. */
const estimatedCaptionRem = 5.375
/** The smallest a wide screen may shrink to finish a row, as a share of its natural width. */
const minimumShrink = 0.6

export type DeviceGalleryMetrics = {
  columns: number
  frameWidth: number
  stageHeight: number
  columnGap: number
  rowGap: number
}

/** A screen's width / height; `compact` is a phone-wide tile such as "add a device"; unknown shapes are phones. */
export type DeviceGalleryShape = number | undefined | 'compact'

type DeviceGalleryTile = { index: number; x: number; width: number }
/** `stageHeight` is the room for the screens of the row: a row of landscape screens on a phone is lower than a phone. */
type DeviceGalleryRow = { tiles: DeviceGalleryTile[]; y: number; height: number; stageHeight: number }
export type DeviceGalleryLayout = DeviceGalleryMetrics & { rows: DeviceGalleryRow[]; height: number }

const galleryColumns = (width: number, rem: number) => {
  if (width < threeColumnsRem * rem) return 2
  if (width < fourColumnsRem * rem) return 3
  return Math.max(4, Math.floor((width + 0.75 * rem) / (columnStepRem * rem)))
}

/** The columns of a gallery of a given width, and the phone that fills one. */
export function deviceGalleryMetrics(width: number, rem = 16): DeviceGalleryMetrics {
  const columns = galleryColumns(width, rem)
  const columnGap = width >= 26 * rem ? 0.75 * rem : 0.5 * rem
  const rowGap = width >= 26 * rem ? rem : 0.75 * rem
  const columnWidth = (width - (columns - 1) * columnGap) / columns
  const frameWidth = Math.max(0, columnWidth - tilePaddingRem * rem)
  return {
    columns,
    frameWidth,
    stageHeight: frameWidth / portraitPhoneRatio,
    columnGap,
    rowGap
  }
}

export function deviceTileWidth(metrics: DeviceGalleryMetrics, shape: DeviceGalleryShape, rem = 16) {
  const column = metrics.frameWidth + tilePaddingRem * rem
  if (shape === undefined || shape === 'compact') return column
  const natural = metrics.stageHeight * shape + tilePaddingRem * rem
  if (shape <= 1) return natural
  const step = column + metrics.columnGap
  const span = Math.min(metrics.columns, Math.max(1, Math.round((natural + metrics.columnGap) / step)))
  return span * step - metrics.columnGap
}

/** A tile's place in a phone's gallery: whether it takes a whole row or half of one, and the shape that row fits. */
export type NarrowGalleryPlace = { order: number; span?: 'row' | 'half'; rowRatio?: number }

/** Any width with three columns gives the same order; this is that of a phone. */
const phoneGalleryWidth = 358

/**
 * Where the tiles of a phone's gallery stand, for the styles that lay it out until it is measured. The page of the
 * server then shows them where they stay. By index, like the ratios.
 */
export function narrowGalleryPlaces(ratios: ReadonlyArray<DeviceGalleryShape>, pack = false): NarrowGalleryPlace[] {
  const places: NarrowGalleryPlace[] = []
  let order = 0
  for (const { tiles } of layoutDeviceGallery({ width: phoneGalleryWidth, ratios, pack }).rows) {
    const shapes = tiles.map(tile => Number(ratios[tile.index]))
    // Landscape screens never share a row with phones here.
    const wide = shapes.every(shape => shape > 1)
    for (const { index } of tiles)
      places[index] = wide
        ? { order: order++, span: tiles.length > 1 ? 'half' : 'row', rowRatio: Math.min(...shapes) }
        : { order: order++ }
  }
  return places
}

export function layoutDeviceGallery({
  width,
  ratios,
  heights = [],
  rem = 16,
  pack = false
}: {
  width: number
  ratios: ReadonlyArray<DeviceGalleryShape>
  /** Measured tile heights by index; unmeasured tiles use an estimate. */
  heights?: ReadonlyArray<number | undefined>
  rem?: number
  /** Let later screens fill gaps left by wide ones. Compact tiles such as "add a device" always stay last. */
  pack?: boolean
}): DeviceGalleryLayout {
  const metrics = deviceGalleryMetrics(width, rem)
  const phoneWidth = deviceTileWidth(metrics, undefined, rem)
  const tileRows: DeviceGalleryTile[][] = []
  let row: DeviceGalleryTile[] = []
  let x = 0
  const close = () => {
    if (!row.length) return
    // Tablets do not fill whole columns. What is left of their row goes between its tiles.
    const spare = width - x + metrics.columnGap
    if (row.length > 1 && spare < phoneWidth) {
      row = row.map((tile, index) => ({ ...tile, x: tile.x + (spare * index) / (row.length - 1) }))
    }
    tileRows.push(row)
    row = []
    x = 0
  }
  const natural = (index: number) => Math.min(deviceTileWidth(metrics, ratios[index], rem), width)
  // On a phone landscape screens stand in pairs, in rows without phones. One that is left without another spans the
  // gallery, where it is about as tall as the phones.
  const narrow = metrics.columns <= 3
  const spansRow = (index: number) => {
    const shape = ratios[index]
    return narrow && typeof shape === 'number' && shape > 1
  }
  const queue = ratios.map((_, index) => index)
  while (queue.length) {
    const remaining = width - x
    let pick = 0
    if (pack && row.length && (spansRow(queue[0]) || natural(queue[0]) > remaining + 0.5)) {
      // Pull forward the next screen that fills the gap, so a wide tablet never leaves a hole before it.
      const fits = queue.findIndex(
        index => ratios[index] !== 'compact' && !spansRow(index) && natural(index) <= remaining + 0.5
      )
      if (fits > 0) pick = fits
    }
    const [index] = queue.splice(pick, 1)
    if (spansRow(index)) {
      const next = pack ? queue.findIndex(spansRow) : queue.slice(0, 1).findIndex(spansRow)
      const half = (width - metrics.columnGap) / 2
      const wide =
        next < 0
          ? [{ index, x: 0, width }]
          : [
              { index, x: 0, width: half },
              { index: queue.splice(next, 1)[0], x: half + metrics.columnGap, width: half }
            ]
      // Packed, they go ahead of a row that still has room, which the tiles after them can then fill.
      if (!pack || !row.length || remaining + 0.5 < phoneWidth) close()
      tileRows.push(wide)
      continue
    }
    const tileWidth = natural(index)
    if (row.length && tileWidth > remaining + 0.5) {
      // A wide screen that nearly fits shrinks into the rest of the row instead of leaving a gap behind it.
      if (tileWidth > phoneWidth && remaining >= Math.max(tileWidth * minimumShrink, phoneWidth)) {
        row.push({ index, x, width: remaining })
        close()
        continue
      }
      close()
    }
    row.push({ index, x, width: tileWidth })
    x += tileWidth + metrics.columnGap
  }
  close()
  const stageOf = (tiles: DeviceGalleryTile[]) => {
    if (!tiles.every(tile => spansRow(tile.index))) return metrics.stageHeight
    const screens = tiles.map(tile => (tile.width - tilePaddingRem * rem) / Number(ratios[tile.index]))
    return Math.min(metrics.stageHeight, Math.max(...screens))
  }
  let y = 0
  const rows = tileRows.map(tiles => {
    const stageHeight = stageOf(tiles)
    const estimate = stageHeight + estimatedCaptionRem * rem
    const height = Math.max(...tiles.map(tile => heights[tile.index] ?? estimate))
    const placed = { tiles, y, height, stageHeight }
    y += height + metrics.rowGap
    return placed
  })
  return { ...metrics, rows, height: rows.length ? y - metrics.rowGap : 0 }
}
