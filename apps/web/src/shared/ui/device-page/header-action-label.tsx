'use client'

import { useContext, type ReactNode } from 'react'
import { MobileDeviceActionSlot } from './mobile-device-action-slot'

/** Whether the actions of a machine's page stand in the bar of a phone, where their buttons are round like the others. */
export const useInPhoneBar = () => useContext(MobileDeviceActionSlot) !== null

/**
 * The text of the action beside a machine's name. The bar of a phone has room for the name or for the text, so there
 * the button shows its icon, and only screen readers get the text.
 */
export const HeaderActionLabel = ({ children }: { children: ReactNode }) => (
  <span className={useInPhoneBar() ? 'sr-only' : 'contents'}>{children}</span>
)
