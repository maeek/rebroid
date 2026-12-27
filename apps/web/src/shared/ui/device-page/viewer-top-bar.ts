'use client'

import { createContext } from 'react'

/** The places a screen has in the top bar of its page. Each is null until it is there. */
export type ViewerTopBarPlaces = {
  /** Under the name of the machine. */
  title: HTMLElement | null
  /** At the end of the bar. */
  tools: HTMLElement | null
}

/**
 * The top bar of a page that belongs to its screen: a phone's screen pane and a viewer's own window. The screen puts
 * its controls there and fills the rest edge to edge. Null where the screen brings a bar of its own.
 */
export const ViewerTopBar = createContext<ViewerTopBarPlaces | null>(null)
