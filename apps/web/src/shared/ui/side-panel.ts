import { useEffectEvent, useLayoutEffect } from 'react'

/** Room for a page with a panel beside it, and a mouse. */
export const sidePanelViewport = '(min-width: 80rem) and (pointer: fine)'

let occupant: { replaced: () => void } | null = null

/**
 * Takes the place at the right edge of the screen, where the page makes room for one panel and leaves the shortcuts out
 * (`data-grid-details` in globals.css). A panel that opens there replaces the one before, which hears of it.
 */
export const useSidePanel = (onReplaced: () => void) => {
  const replaced = useEffectEvent(onReplaced)
  useLayoutEffect(() => {
    const previous = occupant
    const self = { replaced: () => replaced() }
    occupant = self
    document.documentElement.dataset.gridDetails = ''
    previous?.replaced()
    return () => {
      if (occupant !== self) return
      occupant = null
      delete document.documentElement.dataset.gridDetails
    }
  }, [])
}
