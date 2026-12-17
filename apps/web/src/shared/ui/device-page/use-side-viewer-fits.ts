import { useLayoutEffect, useState, type RefObject } from 'react'

/** Below this width the page content would be squeezed beside the viewer's 16rem minimum, so the viewer stacks on top. */
export const sideViewerMinWidthRem = 48

const remToPx = (rem: number) => rem * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16)

/**
 * Whether the device layout has room for the viewer beside its content. It measures the layout itself, not the
 * viewport, because the sidebar and shortcuts panel take width the viewport breakpoints cannot see.
 */
export function useSideViewerFits(layout: RefObject<HTMLElement | null>) {
  const [fits, setFits] = useState(true)

  useLayoutEffect(() => {
    const element = layout.current
    if (!element) return
    const update = () => setFits(element.getBoundingClientRect().width >= remToPx(sideViewerMinWidthRem))
    update()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [layout])

  return fits
}
