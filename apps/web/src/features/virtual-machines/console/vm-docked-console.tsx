'use client'

import { useCallback, useLayoutEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { virtualMachineHref } from '@/shared/model/machines/virtual-machine-links'
import { VirtualMachineEventsProvider } from '@/shared/model/virtual-machines/use-virtual-machine-events'
import { usePinnedConsole } from '@/shared/ui/console-player/pinned-console-context'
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
  fullPageHref,
  className,
  runner
}: VmDockedConsoleProps & { pinnedConsole: NonNullable<ReturnType<typeof usePinnedConsole>> }) => {
  const t = useTranslations('virtualMachines.console.pinned')
  const tConsole = useTranslations('virtualMachines.console')
  const { registerConsole, unregisterConsole, restore, pinnedId } = pinnedConsole
  const id = `vm:${hostId}/${uuid}`
  const name = virtualMachineName(initial.machine)
  const [element, setElement] = useState<HTMLDivElement | null>(null)
  const [registration] = useState(() => Symbol('vm dock'))

  const render = useCallback<DockedConsole['render']>(
    ({ floating, onPin, onClosure }) => (
      <VirtualMachineEventsProvider enabled={floating}>
        <VmConsole
          hostId={hostId}
          uuid={uuid}
          initial={initial}
          abilities={abilities}
          hostHref={hostHref}
          fullPageHref={fullPageHref}
          variant={floating ? 'mini' : 'inline'}
          onPin={onPin}
          className={floating ? undefined : 'w-full'}
          onClosure={onClosure}
          runner={floating ? undefined : runner}
        />
      </VirtualMachineEventsProvider>
    ),
    [hostId, uuid, initial, abilities, hostHref, fullPageHref, runner]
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
      closedLabel,
      render
    })
  }, [element, registerConsole, registration, id, name, hostId, uuid, abilities, closedLabel, render])
  useLayoutEffect(() => () => unregisterConsole(registration), [unregisterConsole, registration])

  return (
    <div
      ref={setElement}
      className={className}
    >
      {pinnedId === id ? (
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
