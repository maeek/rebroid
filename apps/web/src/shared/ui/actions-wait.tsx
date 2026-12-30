'use client'

import { createContext, useContext, type ReactNode } from 'react'

const ActionsWaitContext = createContext(false)

/**
 * Around what an earlier visit left on the page. Everything in it can be read and opened at once, and what changes it
 * waits until the page has read it again. Data grids, machine tiles and machine menus follow it by themselves.
 */
export const ActionsWait = ({ waiting, children }: { waiting: boolean; children: ReactNode }) => (
  <ActionsWaitContext value={waiting}>{children}</ActionsWaitContext>
)

export const useActionsWait = () => useContext(ActionsWaitContext)
