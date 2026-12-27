'use client'

import { isVirtualMachineOff, isVirtualMachineRunning } from '@/shared/model/machines/virtual-machine-power-actions'
import { DesktopFrame } from '@/shared/ui/desktop-frame/desktop-frame'
import { DeviceStage } from '@/shared/ui/device-frame/device-frame'
import { machineColors } from '@/shared/ui/machine-icon/machine-color'
import { MachineIconGlyph } from '@/shared/ui/machine-icon/machine-icon'
import { ScreenMorph } from '@/shared/ui/screen-morph'
import { MachineScreen } from './machine-screen'
import { virtualMachineScreen } from './machine-screen-sources'
import type { VirtualMachineSummary } from '@/shared/contracts/virtual-machines'
import type { MachineStateTone } from '@/shared/model/machines/machine-state-tone'
import type { MachineColorSource } from '@/shared/ui/machine-icon/machine-color'

/** The monitor of a virtual machine tile: its screen or icon, lit while it runs and dark while it is off. */
export function VirtualMachineMonitor({
  state,
  icon,
  name,
  color,
  statusText,
  tone,
  screen = null,
  morph = null
}: MachineColorSource & {
  state: VirtualMachineSummary['state']
  icon: string | null | undefined
  statusText: string
  tone: MachineStateTone
  /** The machine whose screen covers the icon while it runs; null for one whose screen the viewer may not see. */
  screen?: Parameters<typeof virtualMachineScreen>[0] | null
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
          tint={machineColors({ name, color })?.background}
          media={frameState === 'live' && screen ? <MachineScreen {...virtualMachineScreen(screen)} /> : undefined}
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
