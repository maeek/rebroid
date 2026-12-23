'use client'

import { isVirtualMachineOff, isVirtualMachineRunning } from '@/shared/model/machines/virtual-machine-power-actions'
import { DesktopFrame } from '@/shared/ui/desktop-frame/desktop-frame'
import { DeviceStage } from '@/shared/ui/device-frame/device-frame'
import { MachineIconGlyph } from '@/shared/ui/machine-icon/machine-icon'
import { ScreenMorph } from '@/shared/ui/screen-morph'
import type { VirtualMachineSummary } from '@/shared/contracts/virtual-machines'
import type { MachineStateTone } from '@/shared/model/machines/machine-state-tone'

/** The monitor of a virtual machine tile: its icon, lit while it runs and dark while it is off. */
export function VirtualMachineMonitor({
  state,
  icon,
  statusText,
  tone,
  morph = null
}: {
  state: VirtualMachineSummary['state']
  icon: string | null | undefined
  statusText: string
  tone: MachineStateTone
  /** The machine this monitor grows into the page of. */
  morph?: { hostId: string; uuid: string } | null
}) {
  let frameState: 'live' | 'idle' | 'off' = 'idle'
  if (isVirtualMachineRunning(state)) frameState = 'live'
  else if (isVirtualMachineOff(state)) frameState = 'off'
  return (
    <DeviceStage>
      <ScreenMorph machine={morph}>
        <DesktopFrame
          state={frameState}
          status={{ label: statusText, tone, title: statusText }}
        >
          <MachineIconGlyph
            icon={icon}
            className='size-7'
            stroke={1.5}
          />
        </DesktopFrame>
      </ScreenMorph>
    </DeviceStage>
  )
}
