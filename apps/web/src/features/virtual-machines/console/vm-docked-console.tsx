'use client'

import { useCallback, useContext, useLayoutEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { virtualMachineHref } from '@/shared/model/machines/virtual-machine-links'
import { ConsolePlayerSkeleton } from '@/shared/ui/console-player/console-player-skeleton'
import { usePinnedConsole } from '@/shared/ui/console-player/pinned-console-context'
import { ViewerTopBar } from '@/shared/ui/device-page/viewer-top-bar'
import { StateView } from '@/shared/ui/state-view'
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
  const { registerConsole, unregisterConsole, restore, pinnedId } = pinnedConsole
  const id = `vm:${hostId}/${uuid}`
  const name = virtualMachineName(initial.machine)
  const [element, setElement] = useState<HTMLDivElement | null>(null)
  const [registration] = useState(() => Symbol('vm dock'))
  const topBar = useContext(ViewerTopBar)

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

  useLayoutEffect(() => {
    if (!element) return
    registerConsole(registration, {
      id,
      name,
      viewerHref: virtualMachineHref(hostId, uuid),
      canExpand: abilities.console.control,
      element,
      topBar,
      closedLabel,
      render
    })
  }, [element, topBar, registerConsole, registration, id, name, hostId, uuid, abilities, closedLabel, render])
  useLayoutEffect(() => () => unregisterConsole(registration), [unregisterConsole, registration])

  return (
    <div
      ref={setElement}
      className={topBar ? 'h-full' : undefined}
    >
      {/* The provider can only fill this place in the browser, so the server's page keeps it open. */}
      {element ? null : <ConsolePlayerSkeleton />}
      {element && pinnedId === id ? (
        <StateView
          scope='grid'
          kind='not-applicable'
          title={t('title')}
          actions={[{ label: t('action'), onClick: () => restore(id) }]}
        />
      ) : null}
    </div>
  )
}
