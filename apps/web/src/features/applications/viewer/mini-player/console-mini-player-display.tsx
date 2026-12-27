'use client'

import { useCallback, useLayoutEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { createPortal } from 'react-dom'
import { cn } from '@/lib/utils'
import { ViewerTopBar } from '@/shared/ui/device-page/viewer-top-bar'
import { DesktopMiniPlayer } from './desktop-mini-player'
import type { ConsoleClosure } from '@/shared/ui/console-player/console-session'
import type { DockedConsole } from '@/shared/ui/console-player/pinned-console-context'

const consoleRatio = 16 / 9

/**
 * Holds one docked console for the provider. The console lives in an element of its own that moves between
 * its page and the mini-player, so pinning and restoring keep its session instead of opening a new one.
 */
export const ConsoleMiniPlayerDisplay = ({
  console: docked,
  attached,
  floating,
  expanded,
  onExpandedChange,
  onRestore,
  onClose,
  onPin
}: {
  console: DockedConsole
  attached: boolean
  floating: boolean
  expanded: boolean
  onExpandedChange: (expanded: boolean) => void
  onRestore: () => void
  onClose: () => void
  onPin?: () => void
}) => {
  const tMini = useTranslations('viewer.miniPlayer')
  const [host] = useState(() => {
    const element = document.createElement('div')
    element.className = 'size-full'
    return element
  })
  const [slot, setSlot] = useState<HTMLDivElement | null>(null)
  const [closure, setClosure] = useState<ConsoleClosure | null>(null)

  useLayoutEffect(() => {
    const parent = floating ? slot : docked.element
    if (!parent || host.parentElement === parent) return
    // A frame in the console loads again when it is taken out and put back, which `moveBefore` does not do.
    if (host.isConnected && parent.isConnected && 'moveBefore' in parent) parent.moveBefore(host, null)
    else parent.appendChild(host)
  }, [floating, slot, docked.element, host])
  // The page's element goes away with the page; the console must not be removed with it.
  useLayoutEffect(() => () => host.remove(), [host])

  const onSlot = useCallback((element: HTMLDivElement | null) => setSlot(element), [])
  const content = createPortal(
    <ViewerTopBar value={floating ? null : docked.topBar}>
      {docked.render({ floating, onPin: floating ? undefined : onPin, onClosure: setClosure })}
    </ViewerTopBar>,
    host
  )

  return (
    <>
      {content}
      {floating ? (
        <DesktopMiniPlayer
          name={docked.name}
          status={closure ? docked.closedLabel(closure) : undefined}
          expanded={expanded}
          canExpand={docked.canExpand}
          aspectRatio={consoleRatio}
          viewerHref={docked.viewerHref}
          restoreLabel={tMini('restoreViewer')}
          onRestoreInline={attached ? onRestore : undefined}
          onOpenViewer={onRestore}
          onClose={onClose}
          onExpandedChange={onExpandedChange}
        >
          <div
            ref={onSlot}
            className={cn('size-full')}
          />
        </DesktopMiniPlayer>
      ) : null}
    </>
  )
}
