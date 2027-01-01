'use client'

import type { ReactNode } from 'react'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { virtualMachineHref } from '@/shared/model/machines/virtual-machine-links'
import { virtualMachineState } from '@/shared/model/machines/virtual-machine-state'
import { DataGridDetailsItem } from '@/shared/ui/data-grid/data-grid-details'
import { useVirtualMachineStateText } from '@/shared/ui/machine-state/virtual-machine-state-badge'
import { ResourceLink } from '@/shared/ui/resource-link'
import { VmStateStatus } from './vm-grid-cells'
import type { VirtualMachineNetworkMachine } from '@/shared/contracts/virtual-machines'

/** A machine in a section of the details beside a list, with its state. */
export const MachineDetailsItem = ({
  machine,
  detail
}: {
  machine: Omit<VirtualMachineNetworkMachine, 'interfaces'>
  detail?: ReactNode
}) => {
  const state = virtualMachineState(machine)
  const { label } = useVirtualMachineStateText()(state)
  return (
    <DataGridDetailsItem
      detail={detail}
      aside={
        <VmStateStatus
          tone={state.tone}
          label={label}
        />
      }
    >
      <ResourceLink href={virtualMachineHref(machine.hostId, machine.uuid)}>{virtualMachineName(machine)}</ResourceLink>
    </DataGridDetailsItem>
  )
}
