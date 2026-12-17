'use client'

import { IconActivity } from '@tabler/icons-react'
import { isVirtualMachineOff, isVirtualMachineRunning } from '@/shared/model/machines/virtual-machine-power-actions'
import { DesktopFrame } from '@/shared/ui/desktop-frame/desktop-frame'
import { DeviceStage } from '@/shared/ui/device-frame/device-frame'
import { MachineIconGlyph } from '@/shared/ui/machine-icon/machine-icon'
import type { VirtualMachineSummary } from '@/shared/contracts/virtual-machines'
import type { MachineStateTone } from '@/shared/model/machines/machine-state-tone'

/** The monitor of a virtual machine tile: live while it runs, dark while it is off, its icon otherwise. */
export function VirtualMachineMonitor({
  state,
  icon,
  statusText,
  tone
}: {
  state: VirtualMachineSummary['state']
  icon: string | null | undefined
  statusText: string
  tone: MachineStateTone
}) {
  const running = isVirtualMachineRunning(state)
  let frameState: 'live' | 'idle' | 'off' = 'idle'
  if (running) frameState = 'live'
  else if (isVirtualMachineOff(state)) frameState = 'off'
  return (
    <DeviceStage>
      <DesktopFrame
        state={frameState}
        status={{ label: statusText, tone, title: statusText }}
      >
        {running ? (
          <IconActivity
            aria-hidden
            className='size-7'
            stroke={1.5}
          />
        ) : (
          <MachineIconGlyph
            icon={icon}
            className='size-7'
            stroke={1.5}
          />
        )}
      </DesktopFrame>
    </DeviceStage>
  )
}
