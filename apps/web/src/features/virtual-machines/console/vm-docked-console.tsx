'use client'

import { useLayoutEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { usePinnedViewer } from '@/features/applications/viewer/mini-player/pinned-viewer-context'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { StateView } from '@/shared/ui/state-view'
import { VmConsole } from './vm-console'

type VmDockedConsoleProps = React.ComponentProps<typeof VmConsole>

/**
 * The console on a machine's page. Under the mini-player provider the provider keeps the console, so pinning it moves
 * the live session to the mini-player and restoring it moves the session back. Without a provider it renders inline.
 */
export const VmDockedConsole = (props: VmDockedConsoleProps) => {
  const pinnedViewer = usePinnedViewer()
  if (!pinnedViewer) return <VmConsole {...props} />
  return (
    <Dock
      {...props}
      pinnedViewer={pinnedViewer}
    />
  )
}

const Dock = ({
  pinnedViewer,
  hostId,
  uuid,
  initial,
  abilities,
  hostHref,
  fullPageHref,
  className
}: VmDockedConsoleProps & { pinnedViewer: NonNullable<ReturnType<typeof usePinnedViewer>> }) => {
  const t = useTranslations('virtualMachines.console.pinned')
  const { registerVm, unregisterVm, restore, pinnedAppId } = pinnedViewer
  const id = `vm:${hostId}/${uuid}`
  const name = virtualMachineName(initial.machine)
  const [element, setElement] = useState<HTMLDivElement | null>(null)
  const [registration] = useState(() => Symbol('vm dock'))

  useLayoutEffect(() => {
    if (!element) return
    registerVm(registration, { id, hostId, uuid, name, initial, abilities, hostHref, fullPageHref, element })
  }, [element, registerVm, registration, id, hostId, uuid, name, initial, abilities, hostHref, fullPageHref])
  useLayoutEffect(() => () => unregisterVm(registration), [unregisterVm, registration])

  return (
    <div
      ref={setElement}
      className={className}
    >
      {pinnedAppId === id ? (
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
