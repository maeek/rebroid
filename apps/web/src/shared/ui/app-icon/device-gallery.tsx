'use client'

import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode
} from 'react'
import { defaultRangeExtractor, useWindowVirtualizer } from '@tanstack/react-virtual'
import { cn } from '@/lib/utils'
import styles from './app-gallery-grid.module.css'
import { layoutDeviceGallery, narrowGalleryPlaces, type DeviceGalleryShape } from './device-gallery-layout'

/** Galleries this long only mount the rows near the viewport. */
const deviceGalleryWindowThreshold = 24

export type DeviceGalleryItem = {
  key: string
  ratio: DeviceGalleryShape
  node: ReactNode
}

type ItemProps = {
  ref: (element: HTMLLIElement | null) => (() => void) | undefined
  style: CSSProperties
  'aria-posinset'?: number
  'aria-setsize'?: number
  'data-gallery-key'?: string
  'data-narrow-span'?: 'row' | 'half'
}

const notMeasured = () => undefined

const DeviceGalleryItemContext = createContext<ItemProps | null>(null)

/** Spread onto a gallery tile's `li`: it positions the tile and reports its height. */
export function useDeviceGalleryItemProps() {
  return useContext(DeviceGalleryItemContext)
}

/** The `li` for a tile whose content does not render its own. */
export function DeviceGalleryTile({ children }: { children: ReactNode }) {
  const gallery = useDeviceGalleryItemProps()
  return (
    <li
      className='min-w-0'
      {...gallery}
    >
      {children}
    </li>
  )
}

type Box = { width: number; top: number; rem: number }

function useGalleryBox(list: React.RefObject<HTMLUListElement | null>, enabled: boolean) {
  const [box, setBox] = useState<Box | null>(null)
  useLayoutEffect(() => {
    const element = list.current
    if (!enabled || !element || typeof ResizeObserver === 'undefined') return
    const update = () => {
      const rect = element.getBoundingClientRect()
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
      const next = { width: rect.width, top: rect.top + window.scrollY, rem }
      setBox(current =>
        current && current.width === next.width && current.top === next.top && current.rem === next.rem ? current : next
      )
    }
    update()
    // Content above the gallery, such as a dismissed notice, moves it without resizing it.
    const observer = new ResizeObserver(update)
    observer.observe(element)
    observer.observe(document.body)
    return () => observer.disconnect()
  }, [list, enabled])
  return enabled ? box : null
}

function useTileHeights(enabled: boolean) {
  const [heights, setHeights] = useState<Record<string, number>>({})
  const observer = useRef<ResizeObserver | null>(null)
  useLayoutEffect(() => {
    if (!enabled || typeof ResizeObserver === 'undefined') return
    observer.current = new ResizeObserver(entries =>
      setHeights(current => {
        let next = current
        for (const entry of entries) {
          const key = (entry.target as HTMLElement).dataset.galleryKey
          const height = Math.round(entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height)
          if (!key || !height || current[key] === height) continue
          if (next === current) next = { ...current }
          next[key] = height
        }
        return next
      })
    )
    return () => observer.current?.disconnect()
  }, [enabled])
  const observe = useCallback((element: HTMLLIElement | null) => {
    if (!element) return
    // Before the first paint, so the rows never move from their estimated places.
    const key = element.dataset.galleryKey
    const height = element.offsetHeight
    if (key && height) setHeights(current => (current[key] === height ? current : { ...current, [key]: height }))
    observer.current?.observe(element)
    return () => observer.current?.unobserve(element)
  }, [])
  return { heights, observe }
}

/**
 * A device gallery: every frame shares one screen height and keeps its real shape, so landscape tablets and phones
 * share a row. Long galleries lay out in JavaScript and mount only the rows near the viewport, which also keeps
 * offscreen tiles from requesting screen captures.
 */
export function DeviceGallery({
  label,
  items,
  pack = false,
  className
}: {
  label: string
  items: DeviceGalleryItem[]
  /** Let later screens fill gaps left by wide ones; tiles render in the packed order, so reading order matches. */
  pack?: boolean
  className?: string
}) {
  'use no memo'

  const list = useRef<HTMLUListElement>(null)
  // Every gallery is laid out from measurements; only long ones also skip offscreen rows.
  const windowed = items.length > deviceGalleryWindowThreshold
  const box = useGalleryBox(list, true)
  const { heights, observe } = useTileHeights(true)
  const [focusedKey, setFocusedKey] = useState<string>()

  const layout = useMemo(
    () =>
      box
        ? layoutDeviceGallery({
            width: box.width,
            ratios: items.map(item => item.ratio),
            heights: items.map(item => heights[item.key]),
            rem: box.rem,
            pack
          })
        : null,
    [box, items, heights, pack]
  )
  const rows = layout?.rows ?? []
  const narrowPlaces = useMemo(
    () =>
      layout
        ? []
        : narrowGalleryPlaces(
            items.map(item => item.ratio),
            pack
          ),
    [layout, items, pack]
  )
  const firstPosition = rows.reduce<number[]>(
    (starts, row, index) => [...starts, index ? starts[index - 1] + rows[index - 1].tiles.length : 0],
    []
  )
  const focusedRow = focusedKey
    ? rows.findIndex(row => row.tiles.some(tile => items[tile.index]?.key === focusedKey))
    : -1

  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useWindowVirtualizer({
    count: rows.length,
    enabled: windowed && !!layout,
    estimateSize: index => (rows[index]?.height ?? 0) + (layout?.rowGap ?? 0),
    getItemKey: index => `${rows[index]?.tiles[0]?.index ?? index}:${rows[index]?.tiles.length ?? 0}`,
    overscan: 2,
    scrollMargin: box?.top ?? 0,
    // Keep a focused tile mounted when the user scrolls it out of view.
    rangeExtractor: range =>
      focusedRow < 0
        ? defaultRangeExtractor(range)
        : [...new Set([...defaultRangeExtractor(range), focusedRow])].sort((a, b) => a - b)
  })
  useLayoutEffect(() => {
    if (layout) virtualizer.measure()
  }, [layout, virtualizer])

  const trackFocus = {
    onFocus: (event: React.FocusEvent<HTMLUListElement>) => {
      const key = (event.target as HTMLElement).closest<HTMLElement>('[data-gallery-key]')?.dataset.galleryKey
      if (key) setFocusedKey(key)
    },
    onBlur: (event: React.FocusEvent<HTMLUListElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setFocusedKey(undefined)
    }
  }

  if (!layout)
    return (
      <div className={cn(styles.root, className)}>
        <ul
          ref={list}
          aria-label={label}
          className={styles.list}
        >
          {/* The same element type as the measured layout, so tiles stay mounted when it arrives. */}
          {items.map((item, index) => {
            const { order, span, rowRatio } = narrowPlaces[index]
            return (
              <DeviceGalleryItemContext.Provider
                key={item.key}
                value={{
                  ref: notMeasured,
                  'data-narrow-span': span,
                  style: { '--narrow-order': order, '--narrow-row-ratio': rowRatio } as CSSProperties
                }}
              >
                {item.node}
              </DeviceGalleryItemContext.Provider>
            )
          })}
        </ul>
      </div>
    )

  return (
    <div className={cn(styles.root, className)}>
      <ul
        ref={list}
        aria-label={label}
        className={cn(styles.list, styles.virtual)}
        style={
          {
            height: layout.height,
            '--device-frame-width': `${layout.frameWidth}px`
          } as CSSProperties
        }
        {...trackFocus}
      >
        {(windowed ? virtualizer.getVirtualIndexes() : rows.map((_, index) => index)).flatMap(rowIndex =>
          (rows[rowIndex]?.tiles ?? []).map((tile, column) => {
            const item = items[tile.index]
            const row = rows[rowIndex]
            return (
              <DeviceGalleryItemContext.Provider
                key={item.key}
                value={{
                  ref: observe,
                  'data-gallery-key': item.key,
                  'aria-posinset': firstPosition[rowIndex] + column + 1,
                  'aria-setsize': items.length,
                  style: {
                    width: tile.width,
                    transform: `translate(${tile.x}px, ${row.y}px)`,
                    '--device-stage-height': `${row.stageHeight}px`
                  } as CSSProperties
                }}
              >
                {item.node}
              </DeviceGalleryItemContext.Provider>
            )
          })
        )}
      </ul>
    </div>
  )
}
