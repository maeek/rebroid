'use client'

import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { sendBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import { sameTarget } from '@/shared/ui/connection-access/same-target'
import { orchestratorRefusal } from '@/shared/ui/console-player/console-session'
import { RemoteScreen, type RemoteScreenProps } from '@/shared/ui/remote-screen/remote-screen'
import { WorkflowDialog } from './remote-desktop-dialogs'
import { connectionsRoute, machineConnectionsQuery } from './use-machine-connections'
import type { RemoteDesktopTicket } from '@/shared/contracts/remote-desktops'
import type { ConsolePlayerProps, ConsolePrompt } from '@/shared/ui/console-player/console-player'
import type { ConsoleClosure } from '@/shared/ui/console-player/console-session'
import type { StateViewAction } from '@/shared/ui/state-view'
import type { RemoteDesktopIdentity } from '@rebroid/core/contracts/remote-desktops'
import type { MachineConnection, SaveMachineConnection } from '@rebroid/core/virtual-machines/connections'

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

/** The attempt ends once the question takes the screen's place, so it never answers. */
const untilAnswered = () => new Promise<never>(() => undefined)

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
  const t = useTranslations('virtualMachines.console.remote.workflow')
  const queryClient = useQueryClient()
  const query = machineConnectionsQuery(hostId, uuid)
  const route = `${connectionsRoute(hostId, uuid)}/${encodeURIComponent(connection.id)}`
  const sessionsUrl = `${route}/sessions`
  /** The person agreed to connect beside a workflow. It counts for that workflow only. */
  const duringAutomation = useRef(false)
  const [waiting, setWaiting] = useState(false)
  const [asking, setAsking] = useState(false)
  const { protocol, host, port } = connection
  const automationActive = automation?.active === true
  useEffect(() => {
    if (!automationActive) duringAutomation.current = false
  }, [automationActive])

  /** Someone may have changed or deleted the connection. The switch then goes back to the console. */
  const readList = () => queryClient.fetchQuery({ ...query, staleTime: 0 })
  const checkList = () => void queryClient.invalidateQueries({ queryKey: query.queryKey })

  const createSession: RemoteScreenProps['createSession'] = async (signal, { askSignIn }) => {
    try {
      return await sendBff<RemoteDesktopTicket>(
        sessionsUrl,
        { target: { protocol, host, port }, duringAutomation: duringAutomation.current, askSignIn },
        'POST',
        signal
      )
    } catch (error) {
      signal.throwIfAborted()
      if (orchestratorRefusal(error) === 'rdp_workflow_active') {
        setWaiting(true)
        // A dialog would cover whatever page the mini-player is on.
        setAsking(variant !== 'mini')
        return untilAnswered()
      }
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
  const trust = async (fingerprint: string) => {
    const identity = await sendBff<RemoteDesktopIdentity>(`${route}/identity`, { fingerprint })
    changeKnown({ identity })
  }
  const chooseSignIn = async (chosen: string, command: string) => {
    // Read again, so that nothing that was changed meanwhile goes back to what this page knows.
    const { connections } = await readList()
    const target = { protocol, host, port }
    const current = connections.find(({ id }) => id === connection.id)
    const { name, username, options } = sameTarget({ ...target, command }, current)
    const draft: SaveMachineConnection = { ...target, name, username, options, signInId: chosen }
    const saved = await sendBff<MachineConnection>(route, draft, 'PATCH')
    changeKnown({ options: saved.options, signInId: saved.signInId })
  }

  const handleClosure = (closure: ConsoleClosure | null) => {
    if (closure === 'workflow') duringAutomation.current = false
    if (closure) checkList()
    onClosure?.(closure)
  }

  const prompt: ConsolePrompt | null = waiting
    ? {
        name: 'workflow',
        title: t('waiting'),
        actions: [{ label: t('open'), onClick: () => setAsking(true) }, openConsole]
      }
    : null

  return (
    <RemoteScreen
      {...screen}
      variant={variant}
      automation={automation}
      protocol={connection.protocol}
      name={connection.name}
      username={connection.username}
      signInId={connection.signInId}
      options={connection.options}
      createSession={createSession}
      sessionsUrl={sessionsUrl}
      readIdentity={async () => {
        const { connections } = await readList()
        return connections.find(({ id }) => id === connection.id)?.identity ?? { pinned: null, offered: null }
      }}
      onTrust={trust}
      chooseSignIn={mayChange ? chooseSignIn : undefined}
      fallbackAction={openConsole}
      prompt={prompt}
      onClosure={handleClosure}
    >
      {children}
      <WorkflowDialog
        open={waiting && asking}
        onOpenChange={setAsking}
        protocol={connection.protocol}
        onConnect={() => {
          duringAutomation.current = true
          setAsking(false)
          setWaiting(false)
        }}
      />
    </RemoteScreen>
  )
}
