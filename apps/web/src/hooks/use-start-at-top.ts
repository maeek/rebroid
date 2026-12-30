'use client'

import { useEffectEvent, useLayoutEffect } from 'react'
import { useHydrated } from './use-hydrated'

/**
 * Shows a loading page from its top. Next.js scrolls to a new page only once the page itself is there, and until then
 * its loading page would stand at the scroll position of the page before. A page that the browser loads whole keeps
 * the position that the browser restores.
 */
export const useStartAtTop = () => {
  const hydrated = useHydrated()
  const start = useEffectEvent(() => {
    if (hydrated) window.scrollTo({ top: 0, behavior: 'instant' })
  })
  useLayoutEffect(() => start(), [])
}
