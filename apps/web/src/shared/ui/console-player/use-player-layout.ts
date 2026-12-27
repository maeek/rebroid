import { useContext } from 'react'
import { cn } from '@/lib/utils'
import { ViewerTopBar } from '@/shared/ui/device-page/viewer-top-bar'

/**
 * The room a screen takes on its page: the shape of a desktop, no taller than what the window shows below the page's
 * name and sections, so a person sees all of it without scrolling. Its skeleton has the same.
 */
export const playerScreenClassName = 'aspect-video max-h-[max(20rem,calc(100dvh-15rem))] w-full'

/** How a player stands on its page. One whose page has a top bar for it fills that page edge to edge. */
export const usePlayerLayout = ({ mini, fullscreen }: { mini: boolean; fullscreen: boolean }) => {
  const inPage = useContext(ViewerTopBar) !== null && !mini
  const fills = fullscreen || mini || inPage
  return {
    rootClassName: cn(
      'relative flex min-w-0 flex-col overflow-clip bg-surface',
      !fullscreen && !inPage && 'rounded-panel border border-border/60',
      fills ? 'h-full min-h-0' : 'w-full'
    ),
    // Clipped and not only hidden: the browser scrolls a hidden overflow to what gets the focus, such as a panel that is
    // still sliding in, and would move the picture with it.
    screenClassName: cn('relative min-h-0 overflow-clip bg-black', fills ? 'flex-1' : playerScreenClassName)
  }
}
