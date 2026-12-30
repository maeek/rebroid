'use client'

import { useTranslations } from 'next-intl'
import { virtualMachineState } from '@/shared/model/machines/virtual-machine-state'
import { virtualMachineRef } from '@/shared/model/workflows/machine-refs'
import { MachineCaption } from '@/shared/ui/machine-state/machine-caption'
import { useVirtualMachineStateText } from '@/shared/ui/machine-state/virtual-machine-state-badge'
import { VirtualMachineMonitor } from './virtual-machine-monitor'
import type { RecentApp } from '@/shared/contracts/recent-app'

/** A recent virtual machine on a gallery card: its monitor, name and type. Its tile in Machines adds the actions. */
export function VirtualMachineTile({ name, vm }: { name: string; vm: NonNullable<RecentApp['vm']> }) {
  const typeName = useTranslations('machines.source')
  const stateText = useVirtualMachineStateText()
  const state = virtualMachineState(vm, { stale: vm.stale })
  const text = stateText(state).text
  return (
    <div className='flex w-full min-w-0 flex-col items-center px-1.5 pt-3 pb-2 text-center'>
      <VirtualMachineMonitor
        state={vm.state}
        icon={vm.icon}
        name={name}
        color={vm.color}
        statusText={text}
        tone={state.tone}
        screen={vm.canViewScreen && !vm.stale ? { hostId: vm.hostId, uuid: vm.uuid, name } : null}
      />
      <span
        className='mt-2.5 line-clamp-2 w-full text-sm leading-5 font-medium [overflow-wrap:anywhere]'
        title={name}
      >
        {name}
      </span>
      <span className='flex h-4 w-full min-w-0 justify-center'>
        <MachineCaption
          machine={virtualMachineRef(vm)}
          detail={typeName('vm')}
        />
      </span>
    </div>
  )
}
