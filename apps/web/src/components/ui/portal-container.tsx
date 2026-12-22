'use client'

import { createContext, useContext } from 'react'

/**
 * Where popups below it render instead of the page's body. An element in fullscreen shows only its descendants, so
 * whatever goes fullscreen provides itself.
 */
export const PortalContainerContext = createContext<HTMLElement | undefined>(undefined)

export const usePortalContainer = () => useContext(PortalContainerContext)
