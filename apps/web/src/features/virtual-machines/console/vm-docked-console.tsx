'use client'

import { useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { virtualMachineHref } from '@/shared/model/machines/virtual-machine-links'
import { ConsoleDock } from '@/shared/ui/console-player/console-dock'
import { usePinnedConsole } from '@/shared/ui/console-player/pinned-console-context'
import { VmConsole } from './vm-console'
import type { ConsoleClosure } from '@/shared/ui/console-player/console-session'
import type { DockedConsole } from '@/shared/ui/console-player/pinned-console-context'

type VmDockedConsoleProps = React.ComponentProps<typeof VmConsole>

/**
 * The console on a machine's page. Under the mini-player provider the provider keeps the console, so pinning it moves
 * the live session to the mini-player and restoring it moves the session back. Without a provider it renders inline.
 */
export const VmDockedConsole = (props: VmDockedConsoleProps) => {
  const pinnedConsole = usePinnedConsole()
  if (!pinnedConsole) return <VmConsole {...props} />
  return (
    <Dock
      {...props}
      pinnedConsole={pinnedConsole}
    />
  )
}

const Dock = ({
  pinnedConsole,
  hostId,
  uuid,
  initial,
  abilities,
  hostHref,
  workflowsHref,
  canStopWorkflow,
  canSetGuestAddress,
  connections,
  sharedFolder,
  remoteDesktopRequest,
  fullPageHref,
  runner
}: VmDockedConsoleProps & { pinnedConsole: NonNullable<ReturnType<typeof usePinnedConsole>> }) => {
  const t = useTranslations('virtualMachines.console.pinned')
  const tConsole = useTranslations('virtualMachines.console')

  const render = useCallback<DockedConsole['render']>(
    ({ floating, onPin, onClosure }) => (
      <VmConsole
        hostId={hostId}
        uuid={uuid}
        initial={initial}
        abilities={abilities}
        hostHref={hostHref}
        workflowsHref={workflowsHref}
        canStopWorkflow={canStopWorkflow}
        canSetGuestAddress={canSetGuestAddress}
        connections={connections}
        sharedFolder={sharedFolder}
        remoteDesktopRequest={remoteDesktopRequest}
        fullPageHref={fullPageHref}
        variant={floating ? 'mini' : 'inline'}
        onPin={onPin}
        onClosure={onClosure}
        runner={floating ? undefined : runner}
      />
    ),
    [
      hostId,
      uuid,
      initial,
      abilities,
      hostHref,
      workflowsHref,
      canStopWorkflow,
      canSetGuestAddress,
      connections,
      sharedFolder,
      remoteDesktopRequest,
      fullPageHref,
      runner
    ]
  )
  const closedLabel = useCallback((closure: ConsoleClosure) => tConsole(`closed.${closure}`), [tConsole])

  return (
    <ConsoleDock
      pinnedConsole={pinnedConsole}
      pinnedTitle={t('title')}
      restoreLabel={t('action')}
      id={`vm:${hostId}/${uuid}`}
      name={virtualMachineName(initial.machine)}
      viewerHref={virtualMachineHref(hostId, uuid)}
      canExpand={abilities.console.control}
      closedLabel={closedLabel}
      render={render}
    />
  )
}
