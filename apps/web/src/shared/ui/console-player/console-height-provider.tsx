'use client'

import { useEffect, type ReactNode } from 'react'
import { defaultConsoleHeight } from './console-height'
import { InitialConsoleHeightContext, shareConsoleHeight } from './console-preferences'

/** Hands on the height that the server read from the cookie. */
export const ConsoleHeightProvider = ({
  initialHeight,
  children
}: {
  initialHeight: number | null
  children: ReactNode
}) => {
  // A height set before there was a cookie, or one whose cookie ran out.
  useEffect(() => shareConsoleHeight(initialHeight), [initialHeight])
  return (
    <InitialConsoleHeightContext value={initialHeight ?? defaultConsoleHeight}>{children}</InitialConsoleHeightContext>
  )
}
