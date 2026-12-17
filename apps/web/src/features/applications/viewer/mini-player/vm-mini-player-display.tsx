'use client'

import { useCallback, useLayoutEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { createPortal } from 'react-dom'
import { VmConsole } from '@/features/virtual-machines/console/vm-console'
import { cn } from '@/lib/utils'
import { virtualMachineHref } from '@/shared/model/machines/virtual-machine-links'
import { VirtualMachineEventsProvider } from '@/shared/model/virtual-machines/use-virtual-machine-events'
import { DesktopMiniPlayer } from './desktop-mini-player'
import type { DockedVmConsole } from './pinned-viewer-context'
import type { ConsoleClosure } from '@/shared/ui/console-player/console-session'

const consoleRatio = 16 / 9

/**
 * Holds one virtual machine console for the provider. The console lives in an element of its own that moves between
 * the machine's page and the mini-player, so pinning and restoring keep its session instead of opening a new one.
 */
export const VmMiniPlayerDisplay = ({
  vm,
  attached,
  floating,
  expanded,
  onExpandedChange,
  onRestore,
  onClose,
  onPin
}: {
  vm: DockedVmConsole
  attached: boolean
  floating: boolean
  expanded: boolean
  onExpandedChange: (expanded: boolean) => void
  onRestore: () => void
  onClose: () => void
  onPin?: () => void
}) => {
  const t = useTranslations('virtualMachines.console')
  const tMini = useTranslations('viewer.miniPlayer')
  const [host] = useState(() => {
    const element = document.createElement('div')
    element.className = 'size-full'
    return element
  })
  const [slot, setSlot] = useState<HTMLDivElement | null>(null)
  const [closure, setClosure] = useState<ConsoleClosure | null>(null)

  useLayoutEffect(() => {
    const parent = floating ? slot : vm.element
    if (parent && host.parentElement !== parent) parent.appendChild(host)
  }, [floating, slot, vm.element, host])
  // The page's element goes away with the page; the console must not be removed with it.
  useLayoutEffect(() => () => host.remove(), [host])

  const onSlot = useCallback((element: HTMLDivElement | null) => setSlot(element), [])
  const console = createPortal(
    <VirtualMachineEventsProvider enabled={floating}>
      <VmConsole
        hostId={vm.hostId}
        uuid={vm.uuid}
        initial={vm.initial}
        abilities={vm.abilities}
        hostHref={vm.hostHref}
        fullPageHref={vm.fullPageHref}
        variant={floating ? 'mini' : 'inline'}
        onPin={floating ? undefined : onPin}
        className={floating ? undefined : 'w-full'}
        onClosure={setClosure}
      />
    </VirtualMachineEventsProvider>,
    host
  )

  return (
    <>
      {console}
      {floating ? (
        <DesktopMiniPlayer
          name={vm.name}
          status={closure ? t(`closed.${closure}`) : undefined}
          expanded={expanded}
          canExpand={vm.abilities.console.control}
          aspectRatio={consoleRatio}
          viewerHref={virtualMachineHref(vm.hostId, vm.uuid)}
          restoreLabel={tMini('restoreViewer')}
          onRestoreInline={attached ? onRestore : undefined}
          onOpenViewer={onRestore}
          onClose={onClose}
          onExpandedChange={onExpandedChange}
        >
          <div
            ref={onSlot}
            className={cn('size-full')}
          />
        </DesktopMiniPlayer>
      ) : null}
    </>
  )
}
