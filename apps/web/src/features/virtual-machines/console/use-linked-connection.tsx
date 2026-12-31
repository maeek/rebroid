'use client'

import { useQueryClient } from '@tanstack/react-query'
import { sendBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import { sameTarget } from '@/shared/ui/connection-access/same-target'
import { connectionRoute, machineConnectionsQuery } from '@/shared/ui/remote-desktop-form/machine-connections-query'
import { useWorkflowQuestion } from './use-workflow-question'
import type { RemoteDesktopTicket } from '@/shared/contracts/remote-desktops'
import type { ConsolePlayerProps } from '@/shared/ui/console-player/console-player'
import type { ConsoleClosure } from '@/shared/ui/console-player/console-session'
import type { RemoteScreenProps } from '@/shared/ui/remote-screen/remote-screen'
import type { RemoteDesktopIdentity } from '@rebroid/core/contracts/remote-desktops'
import type { MachineConnection, SaveMachineConnection } from '@rebroid/core/virtual-machines/connections'

/** How a connection linked to a virtual machine reaches the server, for its screen or for its files alone. */
export const useLinkedConnection = ({
  hostId,
  uuid,
  connection,
  mayChange,
  automation,
  asksAtOnce,
  filesOnly = false
}: {
  hostId: string
  uuid: string
  connection: MachineConnection
  /** Whether the account may change the connection, and so save a sign-in for it while it connects. */
  mayChange: boolean
  automation: ConsolePlayerProps['automation']
  /** The question about a workflow opens its dialog by itself. */
  asksAtOnce: boolean
  /** Over SSH: no terminal opens, and the start command does not run. */
  filesOnly?: boolean
}) => {
  const queryClient = useQueryClient()
  const query = machineConnectionsQuery(hostId, uuid)
  const route = connectionRoute({ hostId, uuid }, connection.id)
  const sessionsUrl = `${route}/sessions`
  const { protocol, host, port, name, username, signInId, options } = connection
  const workflow = useWorkflowQuestion({ machine: { hostId, uuid }, protocol, automation, asksAtOnce })

  /** Someone may have changed or deleted the connection. The page then goes on without it. */
  const readList = () => queryClient.fetchQuery({ ...query, staleTime: 0 })
  const checkList = () => void queryClient.invalidateQueries({ queryKey: query.queryKey })

  const createSession: RemoteScreenProps['createSession'] = async (signal, { askSignIn }) => {
    try {
      return await workflow.mint(signal, duringAutomation =>
        sendBff<RemoteDesktopTicket>(
          sessionsUrl,
          { target: { protocol, host, port }, duringAutomation, askSignIn, filesOnly },
          'POST',
          signal
        )
      )
    } catch (error) {
      signal.throwIfAborted()
      const failure = error instanceof ActionResultError ? error.failure : null
      if (failure?.status === 404 || failure?.messageKey === 'errors.remoteDesktops.targetChanged') checkList()
      throw error
    }
  }

  const changeKnown = (part: Partial<MachineConnection>) =>
    queryClient.setQueryData(
      query.queryKey,
      known =>
        known && {
          ...known,
          connections: known.connections.map(item => (item.id === connection.id ? { ...item, ...part } : item))
        }
    )
  const onTrust = async (fingerprint: string) => {
    const identity = await sendBff<RemoteDesktopIdentity>(`${route}/identity`, { fingerprint })
    changeKnown({ identity })
  }
  const chooseSignIn = async (chosen: string | null, command: string) => {
    // Read again, so that nothing that was changed meanwhile goes back to what this page knows.
    const { connections } = await readList()
    const target = { protocol, host, port }
    const current = connections.find(({ id }) => id === connection.id)
    const same = sameTarget({ ...target, command }, current)
    const draft: SaveMachineConnection = {
      ...target,
      name: same.name,
      username: same.username,
      options: same.options,
      signInId: chosen
    }
    const saved = await sendBff<MachineConnection>(route, draft, 'PATCH')
    changeKnown({ options: saved.options, signInId: saved.signInId })
  }
  // A saved sign-in is for one start command too. Files do not run it, so nobody chooses one there without seeing it.
  const hidesCommand = filesOnly && Boolean(options.command)

  return {
    screen: {
      name,
      username,
      signInId,
      options: hidesCommand ? { ...options, command: '' } : options,
      createSession,
      sessionsUrl,
      readIdentity: async () => {
        const { connections } = await readList()
        return connections.find(({ id }) => id === connection.id)?.identity ?? { pinned: null, offered: null }
      },
      onTrust,
      chooseSignIn: mayChange && !hidesCommand ? chooseSignIn : undefined
    } satisfies Partial<RemoteScreenProps>,
    /** Whether to connect beside a workflow. */
    prompt: workflow.prompt,
    dialog: workflow.dialog,
    onClosure: (closure: ConsoleClosure | null) => {
      workflow.onClosure(closure)
      if (closure) checkList()
    }
  }
}
