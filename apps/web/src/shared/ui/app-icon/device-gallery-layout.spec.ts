import { describe, expect, it } from 'vitest'
import { deviceGalleryMetrics, deviceTileWidth, layoutDeviceGallery } from './device-gallery-layout'

describe('layoutDeviceGallery', () => {
  it('shrinks a wide screen that nearly fits into the rest of a wide row', () => {
    const metrics = deviceGalleryMetrics(800)
    const phone = deviceTileWidth(metrics, undefined)
    expect(metrics.columns).toBe(5)
    const layout = layoutDeviceGallery({ width: 800, ratios: [undefined, undefined, undefined, 1.6, undefined] })
    expect(layout.rows.map(row => row.tiles.map(tile => tile.index))).toEqual([[0, 1, 2, 3], [4]])
    const shrunk = layout.rows[0].tiles[3]
    expect(shrunk.x + shrunk.width).toBeCloseTo(800)
    expect(shrunk.width).toBeCloseTo(2 * phone + metrics.columnGap)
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
})
