'use client'

import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ConsolePlayerSkeleton } from '@/shared/ui/console-player/console-player-skeleton'
import { usePinnedConsole, type DockedConsole } from '@/shared/ui/console-player/pinned-console-context'
import { StateView } from '@/shared/ui/state-view'
import { RemotePlayer } from './remote-player'
import type { RemoteScreenPlace, RemoteScreenProps } from './types'
import type { ConsoleClosure } from '@/shared/ui/console-player/console-session'
import type { Route } from 'next'

export type { RemoteScreenProps } from './types'

/** Where a screen docks: the id it has in the mini-player, such as `remote:<id>`, and the page it returns to. */
type RemoteScreenDock = { id: string; pageHref: Route }

/** A docked screen stands for itself: what a linked machine adds to its console goes with that console. */
type DockedScreenProps = Pick<
  RemoteScreenProps,
  | 'protocol'
  | 'name'
  | 'username'
  | 'signInId'
  | 'options'
  | 'createSession'
  | 'sessionsUrl'
  | 'readIdentity'
  | 'onTrust'
  | 'onWithdrawn'
  | 'connectAtOnce'
  | 'icon'
  | 'viewerHref'
  | 'className'
> & { dock: RemoteScreenDock }

/**
 * The screen or terminal of a remote desktop. With `dock` and the mini-player provider above it, the provider keeps the
 * screen, so a pinned one stays across pages. Otherwise it renders in its place.
 */
export const RemoteScreen = ({
  dock,
  ...props
}: (RemoteScreenProps & RemoteScreenPlace & { dock?: undefined }) | DockedScreenProps) => {
  const pinnedConsole = usePinnedConsole()
  if (!pinnedConsole || !dock) return <RemotePlayer {...props} />
  return (
    <Dock
      {...props}
      dock={dock}
      pinnedConsole={pinnedConsole}
    />
  )
}

const Dock = ({
  pinnedConsole,
  dock: { id, pageHref },
  protocol,
  name,
  username,
  signInId,
  options,
  createSession,
  sessionsUrl,
  readIdentity,
  onTrust,
  onWithdrawn,
  connectAtOnce,
  icon,
  viewerHref,
  className
}: DockedScreenProps & {
  pinnedConsole: NonNullable<ReturnType<typeof usePinnedConsole>>
}) => {
  const t = useTranslations('remoteScreen')
  const { registerConsole, unregisterConsole, restore, pinnedId } = pinnedConsole
  const [element, setElement] = useState<HTMLDivElement | null>(null)
  const [registration] = useState(() => Symbol('remote desktop dock'))
  /** Read when the screen needs them, so a caller's new function does not register the screen again. */
  const calls = useRef({ createSession, readIdentity, onTrust, onWithdrawn })
  useLayoutEffect(() => {
    calls.current = { createSession, readIdentity, onTrust, onWithdrawn }
  })

  const render = useCallback<DockedConsole['render']>(
    ({ floating, onPin, onClosure }) => (
      <RemotePlayer
        protocol={protocol}
        name={name}
        username={username}
        signInId={signInId}
        options={options}
        sessionsUrl={sessionsUrl}
        createSession={(...args) => calls.current.createSession(...args)}
        readIdentity={() => calls.current.readIdentity()}
        onTrust={fingerprint => calls.current.onTrust(fingerprint)}
        onWithdrawn={() => calls.current.onWithdrawn?.()}
        connectAtOnce={connectAtOnce}
        icon={icon}
        viewerHref={viewerHref}
        variant={floating ? 'mini' : 'inline'}
        onPin={onPin}
        onClosure={onClosure}
        className={floating ? undefined : 'w-full'}
      />
    ),
    [protocol, name, username, signInId, options, sessionsUrl, connectAtOnce, icon, viewerHref]
  )
  const closedLabel = useCallback((closure: ConsoleClosure) => t(`closed.${closure}`), [t])

  useLayoutEffect(() => {
    if (!element) return
    registerConsole(registration, {
      id,
      name,
      viewerHref: pageHref,
      canExpand: true,
      element,
      closedLabel,
      render
    })
  }, [element, registerConsole, registration, id, name, pageHref, closedLabel, render])
  useLayoutEffect(() => () => unregisterConsole(registration), [unregisterConsole, registration])

  return (
    <div
      ref={setElement}
      className={className}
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
