'use client'

import { createContext, type ReactNode } from 'react'

/** Set around the list that a page is about. Its row of controls then has the search and the refresh of the page. */
export const ListPageContext = createContext<{ refresh?: ReactNode } | null>(null)

export const ListPageProvider = ({ refresh, children }: { refresh?: ReactNode; children: ReactNode }) => (
  <ListPageContext value={{ refresh }}>{children}</ListPageContext>
)
