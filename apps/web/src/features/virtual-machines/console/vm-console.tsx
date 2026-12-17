'use client'

import { useCallback, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useVirtualMachineActionRunner } from '@/features/virtual-machines/use-virtual-machine-action-runner'
import { sendBff } from '@/lib/http/bff'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import {
  consoleAutomationKey,
  consoleAutomationQueryKey,
  readVirtualMachines
} from '@/shared/model/virtual-machines/virtual-machine-cache'
import { ConsolePlayer, type ConsolePlayerProps } from '@/shared/ui/console-player/console-player'
import { useVirtualMachineConsoleInfo, virtualMachineRoute } from './use-console-info'
import type { VirtualMachineConsoleSession, VirtualMachineDetailRead } from '@/shared/contracts/virtual-machines'
import type { ConsoleAutomationStates } from '@/shared/model/virtual-machines/virtual-machine-cache'
import type { VirtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import type { ConsoleBlockKind, ConsoleSession } from '@/shared/ui/console-player/console-session'
import type { StateViewAction } from '@/shared/ui/state-view'

const stoppedStates = new Set<string>(['shutoff', 'crashed', 'suspended'])
const runningStates = new Set<string>(['running', 'blocked', 'paused', 'shutting-down'])

type VmConsoleProps = {
  hostId: string
  uuid: string
  /** What the page read on the server: the machine's state and its console setup. */
  initial: VirtualMachineDetailRead
  abilities: VirtualMachineAbilities
  /** Where the full page lives; omit it on the full page itself. */
  fullPageHref?: string
  /** The host's page, which an administrator gets when the host refuses the console channel. */
  hostHref?: string
  fill?: boolean
  variant?: ConsolePlayerProps['variant']
  onPin?: () => void
  onClosure?: ConsolePlayerProps['onClosure']
  className?: string
}

/**
 * The console of one virtual machine: the shared player with this machine's session mint, console setup, live state
 * and automation. It needs the machine event stream above it, so the state and the automation banner stay current.
 */
export const VmConsole = ({
  hostId,
  uuid,
  initial,
  abilities,
  fullPageHref,
  hostHref,
  fill,
  variant,
  onPin,
  onClosure,
  className
}: VmConsoleProps) => {
  const t = useTranslations('virtualMachines.console')
  const runner = useVirtualMachineActionRunner()
  const target = useMemo(() => ({ hostId, uuid }), [hostId, uuid])

  const list = useQuery({
    queryKey: virtualMachineListQueryKey,
    queryFn: ({ signal }) => readVirtualMachines(signal),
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
  const stopped = stoppedStates.has(machine.state)

  let block: ConsoleBlockKind | null = null
  if (stopped) block = 'stopped'
  else if (consoleInfo.vnc.state === 'setup-required') block = 'setup-required'
  else if (consoleInfo.vnc.state === 'restart-required') block = 'restart-required'
  else if (consoleInfo.vnc.state === 'unreachable') block = 'unreachable'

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
    'restart-required': abilities.restart
      ? [
          {
            label: t('actions.reboot'),
            variant: 'primary',
            pending: runner.pending(target) === 'reboot',
            onClick: () => void runner.run(target, 'reboot')
          }
        ]
      : [],
    'forwarding-refused': hostHref ? [{ label: t('actions.host'), href: hostHref }] : []
  }

  const reason = consoleInfo.vnc.reason
  return (
    <ConsolePlayer
      createSession={createSession}
      block={block}
      blockDetail={block === 'setup-required' && reason ? t(`setupReason.${reason}`) : undefined}
      blockActions={blockActions}
      machineRunning={runningStates.has(machine.state)}
      clipboard={consoleInfo.clipboard}
      capabilities={abilities.console}
      automation={{ active: automationState.automation === 'active', viewerInput: automationState.viewerInput }}
      keyboardLayout={consoleInfo.keyboardLayout}
      fullPageHref={fullPageHref}
      fill={fill}
      variant={variant}
      onPin={onPin}
      onClosure={onClosure}
      className={className}
    />
  )
}
