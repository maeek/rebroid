'use client'

import type { ComponentProps } from 'react'
import { useTranslations } from 'next-intl'
import { type VirtualMachineListItem } from '@/shared/model/machines/machine-list-item'
import { virtualMachineState } from '@/shared/model/machines/virtual-machine-state'
import { virtualMachineRef } from '@/shared/model/workflows/machine-refs'
import { VirtualMachineMonitor } from '@/shared/ui/app-icon/virtual-machine-monitor'
import { useVirtualMachineStateText } from '@/shared/ui/machine-state/virtual-machine-state-badge'
import { MachineTile } from '@/shared/ui/machine-tile/machine-tile'

/** A virtual machine in the gallery: a monitor, its name, its type and its actions. */
export function VirtualMachineInventoryTile({
  item,
  shuttingDown,
  showScreen,
  showHost,
  ...tile
}: {
  item: VirtualMachineListItem
  /** A shutdown the machine accepted has yet to finish. */
  shuttingDown: boolean
  /** Whether the monitor shows what the machine's screen shows. */
  showScreen: boolean
  /** Whether it says which host it runs on, which matters only with several. */
  showHost: boolean
} & Pick<ComponentProps<typeof MachineTile>, 'identifier' | 'groups' | 'quickAction' | 'selection' | 'onSelect'>) {
  const typeName = useTranslations('machines.source')
  const machineState = useTranslations('machines.machineState')
  const stateText = useVirtualMachineStateText()
  const { machine, host } = item
  const state = virtualMachineState(machine, { inFlightShutdown: shuttingDown, stale: host?.stale ?? false })
  const status = stateText(state).text
  return (
    <MachineTile
      {...tile}
      id={item.id}
      name={item.name}
      href={item.href}
      status={status}
      machine={virtualMachineRef(machine)}
      caption={[
        typeName('vm'),
        showHost ? (host?.name ?? machine.hostId) : null,
        machine.restartNeeded ? machineState('restartNeeded') : null
      ]
        .filter(Boolean)
        .join(' · ')}
      monitor={
        <VirtualMachineMonitor
          state={machine.state}
          icon={machine.icon ?? machine.osIcon}
          name={item.name}
          color={machine.color}
          statusText={status}
          tone={state.tone}
          screen={showScreen ? { hostId: machine.hostId, uuid: machine.uuid, name: item.name } : null}
          morph={machine}
        />
      }
    />
  )
}
