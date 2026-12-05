'use client'

import type { ReactNode } from 'react'
import { RuntimePowerDialogs } from './dialogs/runtime-power-dialogs'
import { RuntimePowerActionProvider } from './runtime-power-action-context'

export const AppViewerPowerProvider = ({ children }: { children: ReactNode }) => (
  <RuntimePowerActionProvider>
    {children}
    <RuntimePowerDialogs />
  </RuntimePowerActionProvider>
)
