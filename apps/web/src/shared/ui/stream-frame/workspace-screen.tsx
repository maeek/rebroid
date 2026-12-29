'use client'

import { useCallback, useLayoutEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { containerWorkspaceHref } from '@/shared/model/machines/container-workspace'
import { ConsoleDock } from '@/shared/ui/console-player/console-dock'
import { usePinnedConsole, type DockedConsole } from '@/shared/ui/console-player/pinned-console-context'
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
  usedByWorkflow,
  workflowsHref,
  fullPageHref,
  onEnded
}: WorkspaceScreenProps & { pinnedConsole: NonNullable<ReturnType<typeof usePinnedConsole>> }) => {
  const t = useTranslations('containerScreen')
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
        usedByWorkflow={usedByWorkflow}
        workflowsHref={workflowsHref}
        fullPageHref={fullPageHref}
        variant={floating ? 'mini' : 'inline'}
        onEnded={reason => ended.current?.(reason)}
        onPin={onPin}
        onClosure={onClosure}
      />
    ),
    [workspaceId, name, canControl, running, usedByWorkflow, workflowsHref, fullPageHref]
  )
  const closedLabel = useCallback((closure: ConsoleClosure) => t(`ended.${streamEndingOf(closure)}`), [t])

  return (
    <ConsoleDock
      pinnedConsole={pinnedConsole}
      pinnedTitle={t('pinned.title')}
      restoreLabel={t('pinned.action')}
      id={`container-workspace:${workspaceId}`}
      name={name}
      viewerHref={containerWorkspaceHref(workspaceId)}
      canExpand={canControl}
      closedLabel={closedLabel}
      render={render}
    />
  )
}
