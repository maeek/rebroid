'use client'

import { createContext, useContext, useState, type ReactNode } from 'react'
import { gridCardsCookie, type CardList } from './grid-view-preference'

const GridViewsContext = createContext<{
  shownAsCards: ReadonlySet<CardList>
  showAsCards: (list: CardList, cards: boolean) => void
}>({
  shownAsCards: new Set(),
  showAsCards: () => {}
})

const saveCards = (list: CardList, cards: boolean) => {
  const secure = window.location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = `${gridCardsCookie(list)}=${cards}; Path=/; Max-Age=${cards ? 31536000 : 0}; SameSite=Lax${secure}`
}

/** Which lists this browser shows as cards. The layout reads it from the request, so that no list changes after it loads. */
export const GridViewsProvider = ({ initial, children }: { initial: readonly CardList[]; children: ReactNode }) => {
  const [shownAsCards, setShownAsCards] = useState<ReadonlySet<CardList>>(() => new Set(initial))

  return (
    <GridViewsContext.Provider
      value={{
        shownAsCards,
        showAsCards: (list, cards) => {
          saveCards(list, cards)
          setShownAsCards(current => {
            const next = new Set(current)
            if (cards) next.add(list)
            else next.delete(list)
            return next
          })
        }
      }}
    >
      {children}
    </GridViewsContext.Provider>
  )
}

export const useGridViews = () => useContext(GridViewsContext)
