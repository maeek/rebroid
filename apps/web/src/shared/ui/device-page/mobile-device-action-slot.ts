'use client'

import { createContext } from 'react'

/** Where the menu of a machine's heading stands on a phone: in the breadcrumb row, which already names the machine. */
export const MobileDeviceActionSlot = createContext<HTMLDivElement | null>(null)
