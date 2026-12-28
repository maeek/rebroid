'use client'

import { createContext, useContext } from 'react'
import type { useRuntimePower } from './use-runtime-power'

export const RuntimePowerActionContext = createContext<ReturnType<typeof useRuntimePower> | null>(null)

export const useRuntimePowerActionContext = () => {
  const context = useContext(RuntimePowerActionContext)

  if (!context) {
    throw new Error('useRuntimePowerActionContext must be used within AppViewerPowerProvider')
  }

  return context
}
