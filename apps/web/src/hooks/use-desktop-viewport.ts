'use client'

import { useMediaQuery } from './use-media-query'

export const desktopViewport = '(min-width: 64rem)'

/** True at the `lg` breakpoint and up; null until the client knows. */
export const useDesktopViewport = () => useMediaQuery(desktopViewport, null)
