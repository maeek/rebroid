'use client'

import { useCallback, useContext, useLayoutEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { containerWorkspaceHref } from '@/shared/model/machines/container-workspace'
import { ConsolePlayerSkeleton } from '@/shared/ui/console-player/console-player-skeleton'
import { usePinnedConsole, type DockedConsole } from '@/shared/ui/console-player/pinned-console-context'
import { ViewerTopBar } from '@/shared/ui/device-page/viewer-top-bar'
import { StateView } from '@/shared/ui/state-view'
import { StreamPlayer } from './stream-player'
import { streamEndingOf } from './workspace-stream'
import type { WorkspaceScreenProps } from './types'
import type { ConsoleClosure } from '@/shared/ui/console-player/console-session'

export type { WorkspaceScreenProps } from './types'

/**
 * The screen of a container workspace. Under the mini-player provider the provider keeps the screen, so a pinned one
 * stays across pages. Without a provider it renders in its place.
 */
export const WorkspaceScreen = (props: WorkspaceScreenProps) => {
  const pinnedConsole = usePinnedConsole()
  if (!pinnedConsole) return <StreamPlayer {...props} />
  return (
    <Dock
      {...props}
      pinnedConsole={pinnedConsole}
    />
  )
}

const Dock = ({
  pinnedConsole,
  workspaceId,
  name,
  canControl,
  running,
  fullPageHref,
  onEnded
}: WorkspaceScreenProps & { pinnedConsole: NonNullable<ReturnType<typeof usePinnedConsole>> }) => {
  const t = useTranslations('containerScreen')
  const { registerConsole, unregisterConsole, restore, pinnedId } = pinnedConsole
  const id = `container-workspace:${workspaceId}`
  const [element, setElement] = useState<HTMLDivElement | null>(null)
  const [registration] = useState(() => Symbol('workspace dock'))
  const topBar = useContext(ViewerTopBar)
  /** Read when the stream ends, so a caller's new function does not register the screen again. */
  const ended = useRef(onEnded)
  useLayoutEffect(() => {
    ended.current = onEnded
  }, [onEnded])

  const render = useCallback<DockedConsole['render']>(
    ({ floating, onPin, onClosure }) => (
      <StreamPlayer
        workspaceId={workspaceId}
        name={name}
        canControl={canControl}
        running={running}
        fullPageHref={fullPageHref}
        variant={floating ? 'mini' : 'inline'}
        onEnded={reason => ended.current?.(reason)}
        onPin={onPin}
        onClosure={onClosure}
      />
    ),
    [workspaceId, name, canControl, running, fullPageHref]
  )
  const closedLabel = useCallback((closure: ConsoleClosure) => t(`ended.${streamEndingOf(closure)}`), [t])

  useLayoutEffect(() => {
    if (!element) return
    registerConsole(registration, {
      id,
      name,
      viewerHref: containerWorkspaceHref(workspaceId),
      canExpand: canControl,
      element,
      topBar,
      closedLabel,
      render
    })
  }, [element, topBar, registerConsole, registration, id, name, workspaceId, canControl, closedLabel, render])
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
          title={t('pinned.title')}
          actions={[{ label: t('pinned.action'), onClick: () => restore(id) }]}
        />
      ) : null}
    </div>
  )
}
