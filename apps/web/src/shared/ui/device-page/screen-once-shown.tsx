'use client'

import { useContext, useState, type ReactNode } from 'react'
import { ConsolePlayerSkeleton } from '@/shared/ui/console-player/console-player-skeleton'
import { DisplayViewerVisibility } from './display-viewer-visibility'

/**
 * Opens a machine's screen the first time its place on the page shows, and keeps it from then on. A phone shows the
 * page first, and a stream nobody sees would only cost its data and a session.
 */
export const ScreenOnceShown = ({ children }: { children: ReactNode }) => {
  const visible = useContext(DisplayViewerVisibility)
  const [shown, setShown] = useState(visible)
  if (visible && !shown) setShown(true)
  return shown ? children : <ConsolePlayerSkeleton />
}
