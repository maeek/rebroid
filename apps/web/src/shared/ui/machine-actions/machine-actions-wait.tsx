'use client'

import { createContext, useContext, type ReactNode } from 'react'

const MachineActionsWaitContext = createContext(false)

/**
 * Around machines that an earlier visit left on the page. Their links work at once, and what changes them waits until
 * the page has read them again.
 */
export const MachineActionsWait = ({ waiting, children }: { waiting: boolean; children: ReactNode }) => (
  <MachineActionsWaitContext value={waiting}>{children}</MachineActionsWaitContext>
)

export const useMachineActionsWait = () => useContext(MachineActionsWaitContext)
