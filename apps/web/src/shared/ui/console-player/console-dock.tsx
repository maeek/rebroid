'use client'

import { useContext, useLayoutEffect, useState } from 'react'
import { ViewerTopBar } from '@/shared/ui/device-page/viewer-top-bar'
import { StateView } from '@/shared/ui/state-view'
import { ConsolePlayerSkeleton } from './console-player-skeleton'
import type { DockedConsole, usePinnedConsole } from './pinned-console-context'

/**
 * The place of a console on its page while the mini-player provider keeps the console itself. Pinning moves the live
 * session to the mini-player and restoring it moves the session back.
 *
 * `render` and `closedLabel` must be memoized: a new one registers the console again.
 */
export const ConsoleDock = ({
  pinnedConsole,
  pinnedTitle,
  restoreLabel,
  id,
  name,
  viewerHref,
  canExpand,
  closedLabel,
  render
}: Omit<DockedConsole, 'element' | 'topBar'> & {
  pinnedConsole: NonNullable<ReturnType<typeof usePinnedConsole>>
  pinnedTitle: string
  restoreLabel: string
}) => {
  const { registerConsole, unregisterConsole, restore, pinnedId } = pinnedConsole
  const [element, setElement] = useState<HTMLDivElement | null>(null)
  const [registration] = useState(() => Symbol('console dock'))
  const topBar = useContext(ViewerTopBar)

  useLayoutEffect(() => {
    if (!element) return
    registerConsole(registration, { id, name, viewerHref, canExpand, element, topBar, closedLabel, render })
  }, [element, topBar, registerConsole, registration, id, name, viewerHref, canExpand, closedLabel, render])
  // Only when the page goes away. Unregistering on a change would close the live session.
  useLayoutEffect(() => () => unregisterConsole(registration), [unregisterConsole, registration])

  return (
    <div
      ref={setElement}
      className={topBar ? 'h-full' : undefined}
    >
      {/* The provider can only fill this place in the browser, so the server's page keeps it open. */}
      {element ? null : <ConsolePlayerSkeleton />}
      {element && pinnedId === id ? (
        <StateView
          scope='grid'
          kind='not-applicable'
          title={pinnedTitle}
          actions={[{ label: restoreLabel, onClick: () => restore(id) }]}
        />
      ) : null}
    </div>
  )
}
