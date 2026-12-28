'use client'

import { useCallback, useLayoutEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { ConsoleDock } from '@/shared/ui/console-player/console-dock'
import { usePinnedConsole, type DockedConsole } from '@/shared/ui/console-player/pinned-console-context'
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
  | 'chooseSignIn'
  | 'onFiles'
  | 'sharedFolder'
  | 'connectAtOnce'
  | 'connectRequest'
  | 'icon'
  | 'viewerHref'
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
  chooseSignIn,
  onFiles,
  sharedFolder,
  connectAtOnce,
  connectRequest,
  icon,
  viewerHref
}: DockedScreenProps & {
  pinnedConsole: NonNullable<ReturnType<typeof usePinnedConsole>>
}) => {
  const t = useTranslations('remoteScreen')
  /** Read when the screen needs them, so a caller's new function does not register the screen again. */
  const calls = useRef({ createSession, readIdentity, onTrust, onWithdrawn, chooseSignIn, onFiles })
  useLayoutEffect(() => {
    calls.current = { createSession, readIdentity, onTrust, onWithdrawn, chooseSignIn, onFiles }
  })
  const savesSignIn = chooseSignIn !== undefined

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
        chooseSignIn={savesSignIn ? async (...args) => calls.current.chooseSignIn?.(...args) : undefined}
        onFiles={files => calls.current.onFiles?.(files)}
        sharedFolder={sharedFolder}
        connectAtOnce={connectAtOnce}
        connectRequest={connectRequest}
        icon={icon}
        viewerHref={viewerHref}
        variant={floating ? 'mini' : 'inline'}
        onPin={onPin}
        onClosure={onClosure}
      />
    ),
    [
      protocol,
      name,
      username,
      signInId,
      options,
      savesSignIn,
      sessionsUrl,
      sharedFolder,
      connectAtOnce,
      connectRequest,
      icon,
      viewerHref
    ]
  )
  const closedLabel = useCallback((closure: ConsoleClosure) => t(`closed.${closure}`), [t])

  return (
    <ConsoleDock
      pinnedConsole={pinnedConsole}
      pinnedTitle={t('pinned.title')}
      restoreLabel={t('pinned.action')}
      id={id}
      name={name}
      viewerHref={pageHref}
      canExpand
      closedLabel={closedLabel}
      render={render}
    />
  )
}
