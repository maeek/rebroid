'use client'

import type { ReactNode } from 'react'
import { RuntimePowerActionContext } from './runtime-power-action-context'
import { RuntimePowerDialogs } from './runtime-power-dialogs'
import { useRuntimePower } from './use-runtime-power'

export const AppViewerPowerProvider = ({ children }: { children: ReactNode }) => (
  <RuntimePowerActionContext.Provider value={useRuntimePower()}>
    {children}
    <RuntimePowerDialogs />
  </RuntimePowerActionContext.Provider>
)
