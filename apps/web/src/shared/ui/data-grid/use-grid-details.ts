'use client'

import { useRef, type RefObject } from 'react'
import { useSearchParams } from 'next/navigation'
import { useMediaQuery } from '@/hooks/use-media-query'
import { afterClosingBackEntry } from '@/lib/navigation/back-layers'
import { sidePanelViewport } from '@/shared/ui/side-panel'

const param = 'details'

/** How the address of a list names the row whose details are open. */
export type GridDetailsAddress = {
  openId: string | null
  /** The address now, with this row open or with none. */
  hrefFor: (id: string | null) => URL | string
}

export type GridDetailsState = {
  /** The row whose details are open. The list may not hold it any more. */
  openId: string | null
  open: (id: string, options?: { focusPanel?: boolean }) => void
  close: () => void
  /** Set when a keyboard opened the row, so the panel takes the focus. */
  focusPanelRef: RefObject<boolean>
}

const detailsHref = (id: string | null) => {
  const url = new URL(window.location.href)
  if (id === null) url.searchParams.delete(param)
  else url.searchParams.set(param, id)
  return url
}

type DetailsHistory = { rebroidDetails?: boolean; rebroidDetailsList?: boolean } | null
const historyState = () => window.history.state as DetailsHistory

/** What a new address of the entry keeps in its state, so that closing the details still goes back to the list. */
export const detailsMark = () => (atDetails() ? { rebroidDetails: true } : null)

/** Whether this step of the history opened the details of a row. */
export const atDetails = () => Boolean(historyState()?.rebroidDetails)

/** Whether this step of the history is the list from before the details of a row opened. */
export const atDetailsList = () => Boolean(historyState()?.rebroidDetailsList)

/** Back to the list from before the details opened, or on to its address if a link opened them. */
export const leaveDetails = (listHref: URL | string) => {
  if (atDetails()) window.history.back()
  else window.history.replaceState(null, '', listHref)
}

/** The address of a list after a new search, filter or order, with the row that is open now. */
export const keepOpenDetails = <Href extends string>(href: Href) => {
  const id = new URL(window.location.href).searchParams.get(param)
  if (id === null) return href
  return `${href}${href.includes('?') ? '&' : '?'}${new URLSearchParams({ [param]: id })}` as Href
}

/**
 * The row of a list whose details are open beside it. The address names it, so Back closes the panel and a reload or a
 * shared link opens it. Undefined where there is no room for a panel. A page has one list with details.
 *
 * The row is the parameter `details`, or what a list says that has addresses of its own for its rows.
 */
export const useGridDetails = (address?: GridDetailsAddress): GridDetailsState | undefined => {
  const named = useSearchParams().get(param)
  const { openId, hrefFor } = address ?? { openId: named, hrefFor: detailsHref }
  const focusPanelRef = useRef(false)
  const roomy = useMediaQuery(sidePanelViewport, false)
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
    close: () => leaveDetails(hrefFor(null))
  }
}
