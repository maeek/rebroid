'use client'

import { RemoteScreen, type RemoteScreenProps } from '@/shared/ui/remote-screen/remote-screen'
import { useLinkedConnection } from './use-linked-connection'
import type { ConsolePlayerProps } from '@/shared/ui/console-player/console-player'
import type { StateViewAction } from '@/shared/ui/state-view'
import type { MachineConnection } from '@rebroid/core/virtual-machines/connections'

type LinkedConsoleProps = Omit<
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
  | 'chooseSignIn'
  | 'fallbackAction'
  | 'prompt'
> &
  Pick<ConsolePlayerProps, 'variant' | 'onPin' | 'onClosure'> & {
    hostId: string
    uuid: string
    connection: MachineConnection
    /** Whether the account may change the connection, and so save a sign-in for it while it connects. */
    mayChange: boolean
    openConsole: StateViewAction
  }

/** A connection linked to a virtual machine, in the place of the machine's own console. Give it a `key` of its target. */
export const LinkedConsole = ({
  hostId,
  uuid,
  connection,
  mayChange,
  openConsole,
  variant,
  automation,
  onClosure,
  children,
  ...screen
}: LinkedConsoleProps) => {
  const linked = useLinkedConnection({
    hostId,
    uuid,
    connection,
    mayChange,
    automation,
    // A dialog would cover whatever page the mini-player is on.
    asksAtOnce: variant !== 'mini'
  })
  return (
    <RemoteScreen
      {...screen}
      {...linked.screen}
      variant={variant}
      automation={automation}
      protocol={connection.protocol}
      fallbackAction={openConsole}
      prompt={linked.prompt && { ...linked.prompt, actions: [...linked.prompt.actions, openConsole] }}
      onClosure={closure => {
        linked.onClosure(closure)
        onClosure?.(closure)
      }}
    >
      {children}
      {linked.dialog}
    </RemoteScreen>
  )
}
