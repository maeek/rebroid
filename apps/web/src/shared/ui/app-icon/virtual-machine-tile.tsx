'use client'

import { IconActivity } from '@tabler/icons-react'
import { virtualMachineState } from '@/shared/model/machines/virtual-machine-state'
import { DesktopFrame } from '@/shared/ui/desktop-frame/desktop-frame'
import { DeviceStage } from '@/shared/ui/device-frame/device-frame'
import { MachineIconGlyph } from '@/shared/ui/machine-icon/machine-icon'
import { useVirtualMachineStateText } from '@/shared/ui/machine-state/virtual-machine-state-badge'
import type { RecentApp } from '@/shared/contracts/recent-app'

/** A recent virtual machine on a gallery card: its monitor, name and host. Its tile in Machines adds the actions. */
export function VirtualMachineTile({ name, vm }: { name: string; vm: NonNullable<RecentApp['vm']> }) {
  const stateText = useVirtualMachineStateText()
  const state = virtualMachineState(vm, { stale: vm.stale })
  const text = stateText(state).text
  const running = vm.state === 'running' || vm.state === 'blocked'
  let frameState: 'live' | 'idle' | 'off' = 'idle'
  if (running) frameState = 'live'
  else if (vm.state === 'shutoff' || vm.state === 'crashed') frameState = 'off'
  return (
    <div className='flex w-full min-w-0 flex-col items-center px-1.5 pt-3 pb-2 text-center'>
      <DeviceStage>
        <DesktopFrame
          state={frameState}
          status={{ label: text, tone: state.tone, title: text }}
        >
          {running ? (
            <IconActivity
              aria-hidden
              className='size-7'
              stroke={1.5}
            />
          ) : (
            <MachineIconGlyph
              icon={vm.icon}
              className='size-7'
              stroke={1.5}
            />
          )}
        </DesktopFrame>
      </DeviceStage>
      <span
        className='mt-2.5 line-clamp-2 w-full text-sm leading-5 font-medium [overflow-wrap:anywhere]'
        title={name}
      >
        {name}
      </span>
      <span
        className='block h-4 w-full truncate text-xs leading-4 text-foreground-muted'
        title={vm.hostName}
      >
        {vm.hostName}
      </span>
    </div>
  )
}
