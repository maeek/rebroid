'use client'

import { createContext, useContext, useLayoutEffect, useState, type RefObject } from 'react'
import { useGridViews } from '@/shared/model/settings/grid-views-context'
import type { CardList } from '@/shared/model/settings/grid-view-preference'

export type DataGridView = 'table' | 'cards'

/** Below this width the grid is one narrow list, whatever the view: see `settings-grid` in the grid's styles. */
const cardsMinWidthRem = 44.5

const remToPx = (rem: number) => rem * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16)

/**
 * Whether the grid has room for more than its narrow list. It measures the grid itself, not the window, because the
 * sidebar and the shortcuts panel take width that the window's size does not tell.
 */
const useCardsFit = (grid: RefObject<HTMLElement | null>) => {
  const [fits, setFits] = useState(true)
  useLayoutEffect(() => {
    const element = grid.current
    if (!element) return
    const update = () => setFits(element.getBoundingClientRect().width >= remToPx(cardsMinWidthRem))
    update()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [grid])
  return fits
}

/** The view of a list and whether there is a choice: a list without cards and a narrow one have a single view. */
export const useGridView = (list: CardList | undefined, grid: RefObject<HTMLElement | null>) => {
  const { shownAsCards, showAsCards } = useGridViews()
  const fits = useCardsFit(grid)
  const selectable = list !== undefined && fits
  const view: DataGridView = selectable && shownAsCards.has(list) ? 'cards' : 'table'
  const choose = (next: DataGridView) => {
    if (list) showAsCards(list, next === 'cards')
  }
  return { view, selectable, choose }
}

/** The view that the workspace around a grid shows it in. */
export const DataGridViewContext = createContext<DataGridView>('table')

/** Where the toolbar takes the options of the cards. The grid renders them, because it has the table. */
export const DataGridViewOptionsHost = createContext<HTMLElement | null>(null)

export const useCardsShown = () => useContext(DataGridViewContext) === 'cards'
