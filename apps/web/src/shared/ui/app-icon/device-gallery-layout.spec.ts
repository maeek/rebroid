import { describe, expect, it } from 'vitest'
import { deviceGalleryMetrics, deviceTileWidth, layoutDeviceGallery, portraitPhoneRatio } from './device-gallery-layout'

describe('layoutDeviceGallery', () => {
  it('fits three phones across a phone-width gallery', () => {
    const layout = layoutDeviceGallery({ width: 343, ratios: [undefined, undefined, undefined, undefined] })
    expect(layout.rows.map(row => row.tiles.length)).toEqual([3, 1])
    const last = layout.rows[0].tiles[2]
    expect(last.x + last.width).toBeLessThanOrEqual(343 + 0.5)
  })

  it('gives every frame the same height and a width that follows its screen', () => {
    const metrics = deviceGalleryMetrics(1200)
    const phone = deviceTileWidth(metrics, portraitPhoneRatio)
    const tablet = deviceTileWidth(metrics, 1600 / 2560)
    expect(phone).toBeCloseTo(metrics.frameWidth + 12)
    expect(tablet - 12).toBeCloseTo(metrics.stageHeight * (1600 / 2560))
    expect(tablet).toBeGreaterThan(phone)
  })

  it('keeps a landscape screen as tall as a phone', () => {
    const metrics = deviceGalleryMetrics(1200)
    expect(deviceTileWidth(metrics, 2560 / 1600) - 12).toBeCloseTo(metrics.stageHeight * 1.6)
  })

  it('gives a compact tile the width of a phone', () => {
    const metrics = deviceGalleryMetrics(343)
    expect(deviceTileWidth(metrics, 'compact')).toBeCloseTo(deviceTileWidth(metrics, undefined))
  })

  it('shrinks a wide screen that nearly fits into the rest of a wide row', () => {
    const metrics = deviceGalleryMetrics(800)
    const phone = deviceTileWidth(metrics, undefined)
    const tablet = deviceTileWidth(metrics, 2560 / 1600)
    const width = 3 * (phone + metrics.columnGap) + tablet - 40
    const layout = layoutDeviceGallery({ width, ratios: [undefined, undefined, undefined, 2560 / 1600, undefined] })
    expect(layout.rows.map(row => row.tiles.map(tile => tile.index))).toEqual([[0, 1, 2, 3], [4]])
    const shrunk = layout.rows[0].tiles[3]
    expect(shrunk.x + shrunk.width).toBeCloseTo(width)
    expect(shrunk.width).toBeLessThan(tablet)
  })

  it('gives a landscape screen a row of its own on a phone instead of shrinking it', () => {
    const layout = layoutDeviceGallery({ width: 343, ratios: [undefined, 2560 / 1600, undefined] })
    expect(layout.rows.map(row => row.tiles.map(tile => tile.index))).toEqual([[0], [1], [2]])
    expect(layout.rows[1].tiles[0]).toEqual({ index: 1, x: 0, width: 343 })
  })

  it('never makes a tile wider than the gallery', () => {
    const layout = layoutDeviceGallery({ width: 343, ratios: [undefined, undefined, 2560 / 1600, 4] })
    for (const row of layout.rows) for (const tile of row.tiles) expect(tile.width).toBeLessThanOrEqual(343)
  })

  it('uses the tallest measured tile for a row and stacks rows with the row gap', () => {
    const layout = layoutDeviceGallery({
      width: 343,
      ratios: [undefined, undefined, undefined, undefined],
      heights: [300, 320]
    })
    expect(layout.rows[0].height).toBe(320)
    expect(layout.rows[1].y).toBe(320 + layout.rowGap)
    expect(layout.height).toBe(layout.rows[1].y + layout.rows[1].height)
  })

  it('keeps a compact tile phone-wide and moves it to the next row when it does not fit', () => {
    const metrics = deviceGalleryMetrics(944)
    const phone = deviceTileWidth(metrics, undefined)
    const width = 3 * (phone + metrics.columnGap) + 80
    const layout = layoutDeviceGallery({ width, ratios: [undefined, undefined, undefined, 'compact'] })
    expect(layout.rows).toHaveLength(2)
    expect(layout.rows[1].tiles[0].width).toBeCloseTo(phone)
  })

  it('packs a later phone into the gap a tablet leaves, keeping compact tiles last', () => {
    const tablet = 2560 / 1600
    const ordered = layoutDeviceGallery({ width: 343, ratios: [undefined, undefined, tablet, undefined, 'compact'] })
    expect(ordered.rows.map(row => row.tiles.map(tile => tile.index))).toEqual([[0, 1], [2], [3, 4]])
    const packed = layoutDeviceGallery({
      width: 343,
      ratios: [undefined, undefined, tablet, undefined, 'compact'],
      pack: true
    })
    expect(packed.rows.map(row => row.tiles.map(tile => tile.index))).toEqual([[0, 1, 3], [2], [4]])
  })

  it('moves a landscape screen ahead of a row that only compact tiles can still fill', () => {
    const layout = layoutDeviceGallery({
      width: 343,
      ratios: [undefined, undefined, undefined, undefined, 2560 / 1600, 'compact', 'compact'],
      pack: true
    })
    expect(layout.rows.map(row => row.tiles.map(tile => tile.index))).toEqual([[0, 1, 2], [4], [3, 5, 6]])
    expect(layout.rows.map(row => row.y)).toEqual([...layout.rows.map(row => row.y)].sort((a, b) => a - b))
  })
})
