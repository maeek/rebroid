import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DeviceGallery, useDeviceGalleryItemProps, type DeviceGalleryItem } from './device-gallery'

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function Tile({ name }: { name: string }) {
  const gallery = useDeviceGalleryItemProps()
  return <li {...gallery}>{name}</li>
}

const items = (count: number, ratio?: number): DeviceGalleryItem[] =>
  Array.from({ length: count }, (_, index) => ({
    key: `device-${index}`,
    ratio,
    node: <Tile name={`Device ${index}`} />
  }))

describe('DeviceGallery', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', ResizeObserverStub)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 343,
      height: 0,
      top: 0,
      left: 0,
      right: 343,
      bottom: 0,
      x: 0,
      y: 0,
      toJSON: () => ({})
    })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('places every tile of a short gallery side by side at its screen width', () => {
    render(
      <DeviceGallery
        label='Devices'
        items={[...items(1), { key: 'tablet', ratio: 2560 / 1600, node: <Tile name='Tablet' /> }]}
      />
    )
    const [phone, tablet] = screen.getAllByRole('listitem')
    const offset = (tile: HTMLElement) => tile.style.transform.match(/-?[\d.]+/g)?.map(Number) ?? []
    expect(offset(phone)).toEqual([0])
    expect(offset(tablet)[0]).toBeGreaterThan(parseFloat(phone.style.width))
    expect(offset(tablet)[1] ?? 0).toBe(0)
    expect(parseFloat(tablet.style.width)).toBeGreaterThan(parseFloat(phone.style.width))
  })

  it('mounts only the rows near the viewport in a long gallery and reports each tile position', () => {
    render(
      <DeviceGallery
        label='Devices'
        items={items(90)}
      />
    )
    const tiles = screen.getAllByRole('listitem')
    expect(tiles.length).toBeGreaterThan(0)
    expect(tiles.length).toBeLessThan(90)
    expect(tiles[0]).toHaveAttribute('aria-posinset', '1')
    expect(tiles[0]).toHaveAttribute('aria-setsize', '90')
  })
})
