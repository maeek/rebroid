'use client'

import { useRef, type RefObject } from 'react'
import { useSearchParams } from 'next/navigation'
import { useMediaQuery } from '@/hooks/use-media-query'
import { afterClosingBackEntry } from '@/lib/navigation/back-layers'

const param = 'details'
/** Room for a list with a panel beside it, and a mouse. Anywhere else a row opens its page. */
const detailsViewport = '(min-width: 80rem) and (pointer: fine)'

export type GridDetailsState = {
  /** The row whose details are open. The list may not hold it any more. */
  openId: string | null
  open: (id: string, options?: { focusPanel?: boolean }) => void
  close: () => void
  /** Set when a keyboard opened the row, so the panel takes the focus. */
  focusPanelRef: RefObject<boolean>
}

const hrefFor = (id: string | null) => {
  const url = new URL(window.location.href)
  if (id === null) url.searchParams.delete(param)
  else url.searchParams.set(param, id)
  return url
}

type DetailsHistory = { rebroidDetails?: boolean; rebroidDetailsList?: boolean } | null
const historyState = () => window.history.state as DetailsHistory

/** What a new address of the entry keeps in its state, so that closing the details still goes back to the list. */
export const detailsMark = () => (historyState()?.rebroidDetails ? { rebroidDetails: true } : null)

/** Whether Back has just closed the details, so that the address is that of the list from before they opened. */
export const backFromDetails = (queryBefore: string | undefined) =>
  new URLSearchParams(queryBefore).has(param) && Boolean(historyState()?.rebroidDetailsList)

/** The address of a list after a new search, filter or order, with the row that is open now. */
export const keepOpenDetails = <Href extends string>(href: Href) => {
  const id = new URL(window.location.href).searchParams.get(param)
  if (id === null) return href
  return `${href}${href.includes('?') ? '&' : '?'}${new URLSearchParams({ [param]: id })}` as Href
}

/**
 * The row of a list whose details are open beside it. The address names it, so Back closes the panel and a reload or a
 * shared link opens it. Undefined where rows open their page instead. A page has one list with details.
 */
export const useGridDetails = (): GridDetailsState | undefined => {
  const openId = useSearchParams().get(param)
  const focusPanelRef = useRef(false)
  const roomy = useMediaQuery(detailsViewport, false)
  if (!roomy) return undefined
  return {
    openId,
    focusPanelRef,
    open: (id, options) => {
      if (id === openId) {
        if (options?.focusPanel) document.querySelector<HTMLElement>('[data-slot="data-grid-details"]')?.focus()
        return
      }
      focusPanelRef.current = Boolean(options?.focusPanel)
      afterClosingBackEntry(() => {
        // Going from row to row stays one step for Back.
        if (openId === null) {
          window.history.replaceState({ ...historyState(), rebroidDetailsList: true }, '')
          window.history.pushState({ rebroidDetails: true }, '', hrefFor(id))
        } else window.history.replaceState(detailsMark(), '', hrefFor(id))
      })
    },
    close: () => {
      if (historyState()?.rebroidDetails) window.history.back()
      else window.history.replaceState(null, '', hrefFor(null))
    }
  }
}
