'use client'

import { createContext, type ReactNode } from 'react'

export const MobileDeviceActionSlot = createContext<HTMLDivElement | null>(null)

export const MobileDeviceViewerButton = createContext<ReactNode>(null)
