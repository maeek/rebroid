'use client'

import { useEffect, type RefObject } from 'react'

/** What a drawing on a canvas follows about the page around it. */
export type Drawing = {
  resize: () => void
  readTones: () => void
  setVisible: (visible: boolean) => void
}

/** Keeps a canvas drawing in step with its size, the theme and accent, and whether anyone can see it. */
export const useDrawing = (canvas: RefObject<HTMLCanvasElement | null>, drawing: RefObject<Drawing | null>) => {
  useEffect(() => {
    const element = canvas.current
    if (!element) return
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => drawing.current?.resize())
    sizes?.observe(element)
    const views =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(([entry]) => drawing.current?.setVisible(entry.isIntersecting))
    views?.observe(element)
    const tones = new MutationObserver(() => drawing.current?.readTones())
    tones.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-accent'] })
    const shown = () => {
      if (document.visibilityState === 'visible') drawing.current?.setVisible(true)
    }
    document.addEventListener('visibilitychange', shown)
    return () => {
      sizes?.disconnect()
      views?.disconnect()
      tones.disconnect()
      document.removeEventListener('visibilitychange', shown)
    }
  }, [canvas, drawing])
}
