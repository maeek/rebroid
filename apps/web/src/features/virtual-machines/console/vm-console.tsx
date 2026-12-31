'use client'

import { useCallback, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import {
  useVirtualMachineActionRunner,
  type VirtualMachineActionRunner
} from '@/hooks/use-virtual-machine-action-runner'
import { sendBff } from '@/lib/http/bff'
import { stopMachineWorkflowAction } from '@/server/orchestrator/virtual-machines/actions/machine-workflow-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { virtualMachineRoute } from '@/shared/model/machines/virtual-machine-links'
import {
  isVirtualMachineInactive,
  isVirtualMachineRunning,
  virtualMachinePowerActions
} from '@/shared/model/machines/virtual-machine-power-actions'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import {
  consoleAutomationKey,
  consoleAutomationQueryKey,
  readVirtualMachines
} from '@/shared/model/virtual-machines/virtual-machine-cache'
import { ConsolePlayer, type ConsolePlayerProps } from '@/shared/ui/console-player/console-player'
import { ConsolePlayerSkeleton } from '@/shared/ui/console-player/console-player-skeleton'
import { useConsoleChoice, useRemembersConnection } from '@/shared/ui/console-player/console-preferences'
import { DocsLink } from '@/shared/ui/docs-link'
import {
  ConfirmVirtualMachineActionDialog,
  type ConfirmedVirtualMachineAction
} from '@/shared/ui/virtual-machine-actions/confirm-virtual-machine-action-dialog'
import { useVirtualMachineActionLabels } from '@/shared/ui/virtual-machine-actions/virtual-machine-actions'
import { ConsoleSwitcher, linkChoice } from './console-switcher'
import { LinkedConsole } from './linked-console'
import { RemoteDesktopConsole } from './remote-desktop-console'
import { useVirtualMachineConsoleInfo } from './use-console-info'
import { useMachineConnections } from './use-machine-connections'
import { rdpInfoPollMs, rdpInfoQuery } from './use-rdp-info'
import type { VirtualMachineConsoleSession, VirtualMachineDetailRead } from '@/shared/contracts/virtual-machines'
import type { ConsoleAutomationStates } from '@/shared/model/virtual-machines/virtual-machine-cache'
import type { MachineConnectionAbilities } from '@/shared/permissions/machine-connections'
import type { VirtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import type { ConsoleChoice } from '@/shared/ui/console-player/console-preferences'
import type { ConsoleBlockKind, ConsoleSession } from '@/shared/ui/console-player/console-session'
import type { StateViewAction } from '@/shared/ui/state-view'
import type { Route } from 'next'

type VmConsoleProps = {
  hostId: string
  uuid: string
  /** What the page read on the server: the machine's state and its console setup. */
  initial: VirtualMachineDetailRead
  abilities: VirtualMachineAbilities
  /** Where the full page lives; omit it on the full page itself. */
  fullPageHref?: Route
  /** The host's page, which an administrator gets when the host refuses the console channel. */
  hostHref?: Route
  /** Where the viewer finds the workflow run that holds the console. Omit it for someone who has no such page. */
  workflowsHref?: Route
  /** Whether the viewer may stop a workflow of someone else to get at the console. */
  canStopWorkflow?: boolean
  /** Whether the viewer may enter the address where the guest answers RDP. */
  canSetGuestAddress?: boolean
  /** What the viewer may do with the linked connections. Omit it while they are off, or for someone who may not use them. */
  connections?: MachineConnectionAbilities
  /** The folder that Remote Desktop shows in the guest, for a page that shows it too. */
  sharedFolder?: string
  /** Counts how often the page asked to connect with the chosen Remote Desktop. */
  remoteDesktopRequest?: number
  variant?: ConsolePlayerProps['variant']
  onPin?: () => void
  onClosure?: ConsolePlayerProps['onClosure']
  /** The page's runner while the console sits inline, so both share busy and shutdown state. Omit it elsewhere. */
  runner?: VirtualMachineActionRunner
}

/**
 * The console of one virtual machine: the shared player with this machine's session mint, console setup, live state
 * and automation. It needs the live stream above it, so the state and the automation banner stay current.
 */
export const VmConsole = ({
  runner: pageRunner,
  hostId,
  uuid,
  initial,
  abilities,
  fullPageHref,
  hostHref,
  workflowsHref,
  canStopWorkflow = false,
  canSetGuestAddress = false,
  connections,
  sharedFolder,
  remoteDesktopRequest = 0,
  variant,
  onPin,
  onClosure
}: VmConsoleProps) => {
  // Both exist all the time: the console keeps its session when it moves to the mini-player, where it has its own.
  const ownRunner = useVirtualMachineActionRunner()
  const runner = pageRunner ?? ownRunner
  const t = useTranslations('virtualMachines.console')
  const failure = useFailureText()
  const powerLabel = useVirtualMachineActionLabels()
  const [confirming, setConfirming] = useState<ConfirmedVirtualMachineAction | null>(null)
  const target = useMemo(() => ({ hostId, uuid }), [hostId, uuid])

  const list = useQuery({
    queryKey: virtualMachineListQueryKey,
    queryFn: readVirtualMachines,
    enabled: false
  })
  const automations = useQuery<ConsoleAutomationStates>({
    queryKey: consoleAutomationQueryKey,
    queryFn: () => ({}),
    enabled: false
  })
  const machine = list.data?.machines.find(item => item.hostId === hostId && item.uuid === uuid) ?? initial.machine

  const { info: consoleInfo, refetch: refetchInfo } = useVirtualMachineConsoleInfo(
    hostId,
    uuid,
    initial.console,
    machine.state
  )

  const createSession = useCallback(
    async (signal: AbortSignal): Promise<ConsoleSession> =>
      sendBff<VirtualMachineConsoleSession>(
        `${virtualMachineRoute(hostId, uuid)}/console/sessions`,
        {},
        'POST',
        signal
      ),
    [hostId, uuid]
  )

  const automationState = automations.data?.[consoleAutomationKey(hostId, uuid)] ?? consoleInfo.automation
  const stopped = isVirtualMachineInactive(machine.state)

  let block: ConsoleBlockKind | null = null
  if (stopped) block = 'stopped'
  else if (consoleInfo.vnc.state === 'setup-required') block = 'setup-required'
  else if (consoleInfo.vnc.state === 'restart-required') block = 'restart-required'
  else if (consoleInfo.vnc.state === 'unreachable') block = 'unreachable'

  // A reboot keeps the same QEMU process, so only a shutdown and a start apply the console setup.
  const shutDownActions: StateViewAction[] = []
  const powerActions = virtualMachinePowerActions(machine.state, abilities)
  if (powerActions.includes('shutdown'))
    shutDownActions.push({
      label: powerLabel('shutdown'),
      pending: runner.pending(target) === 'shutdown' || runner.shutdownInFlight(target),
      onClick: () => setConfirming('shutdown')
    })
  // A machine that hangs in a shutdown offers no other one.
  if (powerActions.includes('force-off') && runner.shutdownExpired(target))
    shutDownActions.push({ label: powerLabel('force-off'), onClick: () => setConfirming('force-off') })

  const blockActions: Partial<Record<ConsoleBlockKind, StateViewAction[]>> = {
    stopped: abilities.start
      ? [
          {
            label: t('actions.start'),
            variant: 'primary',
            pending: runner.pending(target) === 'start',
            onClick: () => void runner.run(target, 'start')
          }
        ]
      : [],
    'setup-required': abilities.configureConsole
      ? [
          {
            label: t('actions.setUp'),
            variant: 'primary',
            pending: runner.pending(target) === 'consoleSetup',
            onClick: () => void runner.setUpConsole(target).then(() => refetchInfo())
          }
        ]
      : [],
    'restart-required': shutDownActions,
    'forwarding-refused': hostHref ? [{ label: t('actions.host'), href: hostHref }] : []
  }

  const stopWorkflow = async () => {
    try {
      // The stream says when the console is free.
      unwrapActionResult(await stopMachineWorkflowAction({ hostId, uuid }))
    } catch (error) {
      failure.toast(t('automation.stopFailed'), error)
    }
  }

  const running = isVirtualMachineRunning(machine.state)
  const linked = useMachineConnections(hostId, uuid, connections !== undefined)
  const [stored, store] = useConsoleChoice(hostId, uuid, ['vnc', 'rdp', ...linked.connections.map(linkChoice)])
  const remembersConnection = useRemembersConnection(hostId, uuid)
  /** RDP or the connection was chosen on this page, rather than remembered from another visit. */
  const [justChosen, setJustChosen] = useState(false)
  if (justChosen && !running) setJustChosen(false)
  // The orchestrator does not read what RDP sends, so it takes both permissions and has no view-only mode.
  const mayUseRemoteDesktop = running && abilities.console.control && abilities.console.clipboard
  const rdp = useQuery({
    ...rdpInfoQuery(hostId, uuid),
    enabled: mayUseRemoteDesktop,
    // The answer can be from just before the machine started.
    refetchInterval: ({ state }) => (state.data?.state === 'off' ? rdpInfoPollMs : false)
  })
  const offersRemoteDesktop =
    mayUseRemoteDesktop &&
    (rdp.data ? rdp.data.state === 'available' || rdp.data.state === 'no-address' : stored === 'rdp' && rdp.isPending)
  // RDP is a choice only while the machine runs. The browser remembers it for the next start.
  const choice = stored === 'rdp' && !offersRemoteDesktop ? 'vnc' : stored
  const connection = linked.connections.find(item => linkChoice(item) === choice)
  const choose = (next: ConsoleChoice) => {
    store(next)
    setJustChosen(next !== 'vnc')
  }
  const openConsole: StateViewAction = {
    label: t('remote.openConsole'),
    variant: 'secondary',
    onClick: () => choose('vnc')
  }

  const reason = consoleInfo.vnc.reason
  /** What every screen of the machine shares. */
  const shared = {
    blockActions,
    machineRunning: running,
    automation: { active: automationState.automation === 'active', viewerInput: automationState.viewerInput },
    automationHref: workflowsHref,
    onStopAutomation: canStopWorkflow ? stopWorkflow : undefined,
    icon: machine.icon ?? machine.osIcon ?? 'desktop',
    variant,
    onPin,
    onClosure,
    switcher:
      offersRemoteDesktop || linked.connections.length > 0 ? (
        <ConsoleSwitcher
          value={choice}
          offersRemoteDesktop={offersRemoteDesktop}
          connections={linked.connections}
          onValueChange={choose}
        />
      ) : undefined,
    children: (
      <ConfirmVirtualMachineActionDialog
        action={confirming}
        machineName={virtualMachineName(machine)}
        machines={[machine]}
        onOpenChange={open => {
          if (!open) setConfirming(null)
        }}
        onConfirm={action => void runner.run(target, action)}
      />
    )
  } satisfies Partial<ConsolePlayerProps>
  const remote = {
    ...shared,
    viewerHref: fullPageHref,
    connectAtOnce: justChosen || remoteDesktopRequest > 0,
    connectRequest: remoteDesktopRequest,
    sharedFolder,
    openConsole
  }

  // The console would open, and close again as soon as the list names the connection.
  if (remembersConnection && linked.isPending) return <ConsolePlayerSkeleton />
  // Which saved sign-in the account uses comes with it. Without that RDP would ask for one.
  if (choice === 'rdp' && rdp.isPending) return <ConsolePlayerSkeleton />
  if (connection) {
    return (
      <LinkedConsole
        // What was typed for one computer must never reach another.
        key={[connection.id, connection.protocol, connection.host, connection.port].join()}
        hostId={hostId}
        uuid={uuid}
        connection={connection}
        mayChange={connections?.manage === true}
        {...remote}
      />
    )
  }
  if (choice === 'rdp') {
    return (
      <RemoteDesktopConsole
        hostId={hostId}
        uuid={uuid}
        name={virtualMachineName(machine)}
        canSetAddress={canSetGuestAddress}
        savesSignIn={connections !== undefined}
        {...remote}
      />
    )
  }
  return (
    <ConsolePlayer
      {...shared}
      clipboard={consoleInfo.clipboard}
      onRefreshClipboard={refetchInfo}
      capabilities={abilities.console}
      keyboardLayout={consoleInfo.keyboardLayout}
      fullPageHref={fullPageHref}
      createSession={createSession}
      pictureNote={
        initial.host.kind === 'ssh'
          ? t.rich('streaming.overSsh', {
              docs: text => <DocsLink to='deployment#add-a-host-over-ssh'>{text}</DocsLink>
            })
          : undefined
      }
      block={block}
      blockDetail={block === 'setup-required' && reason ? t(`setupReason.${reason}`) : undefined}
    />
  )
}
