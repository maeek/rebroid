'use client'

import { useState, useSyncExternalStore } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { isVirtualMachineRunning } from '@/shared/model/machines/virtual-machine-power-actions'
import {
  consoleAutomationKey,
  consoleAutomationQueryKey,
  type ConsoleAutomationStates
} from '@/shared/model/virtual-machines/virtual-machine-cache'
import { useConsoleChoice } from '@/shared/ui/console-player/console-preferences'
import { RemoteFiles } from '@/shared/ui/remote-screen/remote-files'
import { sharedFolderOf } from '@/shared/ui/shared-folder/shared-folder'
import { linkChoice } from '../../console/console-switcher'
import { useLinkedConnection } from '../../console/use-linked-connection'
import { useMachineConnections } from '../../console/use-machine-connections'
import { rdpInfoPollMs, rdpInfoQuery } from '../../console/use-rdp-info'
import type { VirtualMachineConsoleInfo, VirtualMachineDetailRead } from '@/shared/contracts/virtual-machines'
import type { MachineConnectionAbilities } from '@/shared/permissions/machine-connections'
import type { ConsoleChoice } from '@/shared/ui/console-player/console-preferences'
import type { StateViewAction } from '@/shared/ui/state-view'
import type { MachineConnection } from '@rebroid/core/virtual-machines/connections'

/** The name of a machine's shared folder. Every Remote Desktop screen of the machine leads to the same guest. */
export const machineSharedFolder = (hostId: string, uuid: string) => `vm:${hostId}/${uuid}`

/** Where the files come from: the id of a linked SSH connection, or the folder shared over Remote Desktop. */
type MachineFilesChoice = 'shared' | (string & {})

type Machine = Pick<VirtualMachineDetailRead['machine'], 'hostId' | 'uuid' | 'state'>

/** The files behind one SSH connection of a machine, over a session of their own. */
const LinkedFiles = ({
  machine: { hostId, uuid, state },
  connection,
  console,
  place,
  mayChange,
  connectAtOnce,
  startAction
}: {
  machine: Machine
  connection: MachineConnection
  console: VirtualMachineConsoleInfo
  place: HTMLElement | null
  mayChange: boolean
  connectAtOnce: boolean
  startAction?: StateViewAction
}) => {
  const t = useTranslations('virtualMachines.console')
  const automations = useQuery<ConsoleAutomationStates>({
    queryKey: consoleAutomationQueryKey,
    queryFn: () => ({}),
    enabled: false
  })
  const { automation, viewerInput } = automations.data?.[consoleAutomationKey(hostId, uuid)] ?? console.automation
  const linked = useLinkedConnection({
    hostId,
    uuid,
    connection,
    mayChange,
    automation: { active: automation === 'active', viewerInput },
    asksAtOnce: place !== null,
    filesOnly: true
  })
  return (
    <RemoteFiles
      {...linked.screen}
      place={place}
      connectAtOnce={connectAtOnce}
      machineRunning={isVirtualMachineRunning(state)}
      stopped={{ title: t('state.stopped.title'), actions: startAction ? [startAction] : [] }}
      prompt={linked.prompt}
      onClosure={linked.onClosure}
    >
      {linked.dialog}
    </RemoteFiles>
  )
}

/**
 * The files of a virtual machine. The page's frame holds them, so a session stays open while its sections change.
 * `session` goes into the frame, and the rest to the section.
 */
export const useMachineFiles = ({
  machine,
  console,
  shown,
  connections,
  mayConnect,
  mine,
  startAction
}: {
  machine: Machine
  console: VirtualMachineConsoleInfo
  /** The section is open. Before that nothing is read. */
  shown: boolean
  /** Present while linked connections are on and the account may use them. */
  connections?: MachineConnectionAbilities
  /** Whether the account may open a screen that it controls, with its clipboard. */
  mayConnect: boolean
  /** Looking at someone else's machine opens no session. */
  mine: boolean
  /** Starts a machine that is off. */
  startAction?: StateViewAction
}) => {
  const { hostId, uuid, state } = machine
  const running = isVirtualMachineRunning(state)
  const [used, setUsed] = useState(shown)
  if (shown && !used) setUsed(true)
  const enabled = used && mayConnect
  /** Where the section shows the files of an SSH connection. */
  const [place, setPlace] = useState<HTMLElement | null>(null)
  const [chosen, setChosen] = useState<MachineFilesChoice | null>(null)

  const linked = useMachineConnections(hostId, uuid, enabled && connections !== undefined)
  const ssh = linked.connections.filter(({ protocol }) => protocol === 'ssh')
  const rdp = useQuery({
    ...rdpInfoQuery(hostId, uuid),
    enabled: enabled && running,
    refetchInterval: ({ state: read }) => (read.data?.state === 'off' ? rdpInfoPollMs : false)
  })
  const ownRdp = rdp.data?.state === 'available' || rdp.data?.state === 'no-address'
  const rdpChoices: ConsoleChoice[] = [
    ...(ownRdp ? (['rdp'] as const) : []),
    ...linked.connections.filter(({ protocol }) => protocol === 'rdp').map(linkChoice)
  ]
  const folder = sharedFolderOf(machineSharedFolder(hostId, uuid))
  const { state: sharing } = useSyncExternalStore(folder.subscribe, folder.getSnapshot, folder.getSnapshot)
  const [screen, chooseScreen] = useConsoleChoice(hostId, uuid, ['vnc', ...rdpChoices])

  // The folder stays with the page while the machine is off.
  const [sharesFolder, setSharesFolder] = useState(false)
  if (rdpChoices.length > 0 && !sharesFolder) setSharesFolder(true)

  // Whoever has Remote Desktop open here finds what they put into the drive, also once the session ended.
  if (chosen === null && ssh.length === 0 && sharing !== 'closed') setChosen('shared')

  const isThere = chosen === 'shared' ? sharesFolder : ssh.some(({ id }) => id === chosen)
  const choice = isThere ? chosen : (ssh[0]?.id ?? null)

  /** The connection whose files were last looked at. Its session stays open beside the shared folder. */
  const [opened, setOpened] = useState<string | null>(null)
  if (place && choice !== null && choice !== 'shared' && opened !== choice) setOpened(choice)
  const connection = ssh.find(({ id }) => id === opened)

  return {
    /** Null while the machine has no SSH connection and the shared folder is not chosen. */
    choice,
    choose: setChosen,
    connections: ssh,
    sharesFolder,
    /** Nothing is known yet, so the section cannot say what there is. */
    loading: linked.isPending || (ssh.length === 0 && enabled && running && rdp.isPending),
    setPlace,
    /** Points the page's screen at Remote Desktop, unless it shows one already. Null where none can open. */
    showRemoteDesktop:
      running && rdpChoices.length > 0
        ? () => (rdpChoices.includes(screen) ? undefined : chooseScreen(rdpChoices[0]))
        : null,
    session: connection ? (
      <LinkedFiles
        // What was typed for one computer must never reach another.
        key={[connection.id, connection.protocol, connection.host, connection.port].join()}
        machine={machine}
        connection={connection}
        console={console}
        place={choice === connection.id ? place : null}
        mayChange={connections?.manage === true}
        // Without a saved one the person would face a form before they know what it is for.
        connectAtOnce={mine && connection.signInId !== null}
        startAction={startAction}
      />
    ) : null
  }
}

export type MachineFilesState = Omit<ReturnType<typeof useMachineFiles>, 'session'>
