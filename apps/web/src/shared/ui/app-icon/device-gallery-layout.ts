/**
 * Justified device gallery layout. Every screen in the gallery is the same height, so phones, portrait tablets and
 * landscape screens share one top and bottom edge at their real shape. Each tile is as wide as its frame, and rows
 * fill greedily from the start edge.
 *
 * The sizes mirror `app-gallery-grid.module.css`, which lays out the same tiles without JavaScript.
 */

export const portraitPhoneRatio = 9 / 19
const maxFrameWidthRem = 7.5
/** From this width frames stop growing with the gallery. */
const wideGalleryRem = 36
/** Tiles have 0.375rem of padding on each side. */
const tilePaddingRem = 0.75
/** Name (up to two lines), detail line and spacing below the frame, before a tile is measured. */
const estimatedCaptionRem = 5.375
/** The smallest a wide screen may shrink to finish a row, as a share of its natural width. */
const minimumShrink = 0.6

export type DeviceGalleryMetrics = {
  frameWidth: number
  stageHeight: number
  columnGap: number
  rowGap: number
}

/** A screen's width / height; `compact` is a phone-wide tile such as "add a device"; unknown shapes are phones. */
export type DeviceGalleryShape = number | undefined | 'compact'

type DeviceGalleryTile = { index: number; x: number; width: number }
type DeviceGalleryRow = { tiles: DeviceGalleryTile[]; y: number; height: number }
export type DeviceGalleryLayout = DeviceGalleryMetrics & { rows: DeviceGalleryRow[]; height: number }

/** Frame size for a gallery of a given width: three phones across on a phone, a fixed size once there is room. */
export function deviceGalleryMetrics(width: number, rem = 16): DeviceGalleryMetrics {
  const wide = width >= wideGalleryRem * rem
  const columns = width >= 19 * rem ? 3 : 2
  const columnGap = width >= 26 * rem ? 0.75 * rem : 0.5 * rem
  const rowGap = width >= 26 * rem ? rem : 0.75 * rem
  const columnWidth = (width - (columns - 1) * columnGap) / columns
  const frameWidth = wide
    ? maxFrameWidthRem * rem
    : Math.max(0, Math.min(maxFrameWidthRem * rem, columnWidth - tilePaddingRem * rem))
  return {
    frameWidth,
    stageHeight: frameWidth / portraitPhoneRatio,
    columnGap,
    rowGap
  }
}

export function deviceTileWidth(metrics: DeviceGalleryMetrics, shape: DeviceGalleryShape, rem = 16) {
  if (shape === 'compact') return metrics.frameWidth + tilePaddingRem * rem
  return metrics.stageHeight * (shape ?? portraitPhoneRatio) + tilePaddingRem * rem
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
  const estimate = metrics.stageHeight + estimatedCaptionRem * rem
  const tileRows: DeviceGalleryTile[][] = []
  let row: DeviceGalleryTile[] = []
  let x = 0
  const close = () => {
    if (!row.length) return
    tileRows.push(row)
    row = []
    x = 0
  }
  const phoneWidth = deviceTileWidth(metrics, undefined, rem)
  const natural = (index: number) => Math.min(deviceTileWidth(metrics, ratios[index], rem), width)
  // On a phone a landscape screen spans the gallery, where it is about as tall as the phones, instead of shrinking
  // into the end of a row below their height.
  const narrow = width < wideGalleryRem * rem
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
      const tile = { index, x: 0, width }
      // Packed, it goes ahead of a row that still has room, which the tiles after it can then fill.
      if (pack && row.length && remaining + 0.5 >= phoneWidth) tileRows.push([tile])
      else {
        close()
        tileRows.push([tile])
      }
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
  let y = 0
  const rows = tileRows.map(tiles => {
    const height = Math.max(...tiles.map(tile => heights[tile.index] ?? estimate))
    const placed = { tiles, y, height }
    y += height + metrics.rowGap
    return placed
  })
  return { ...metrics, rows, height: rows.length ? y - metrics.rowGap : 0 }
}
