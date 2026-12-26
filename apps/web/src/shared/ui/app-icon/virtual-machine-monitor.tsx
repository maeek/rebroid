'use client'

import { isVirtualMachineOff, isVirtualMachineRunning } from '@/shared/model/machines/virtual-machine-power-actions'
import { DesktopFrame } from '@/shared/ui/desktop-frame/desktop-frame'
import { DeviceStage } from '@/shared/ui/device-frame/device-frame'
import { MachineIconGlyph } from '@/shared/ui/machine-icon/machine-icon'
import { ScreenMorph } from '@/shared/ui/screen-morph'
import { MachineScreen } from './machine-screen'
import type { VirtualMachineSummary } from '@/shared/contracts/virtual-machines'
import type { MachineStateTone } from '@/shared/model/machines/machine-state-tone'

type VirtualMachineScreenSource = { hostId: string; uuid: string; name: string }

const screenOf = ({ hostId, uuid, name }: VirtualMachineScreenSource) => ({
  name,
  path: `/api/bff/virtual-machines/machines/${encodeURIComponent(hostId)}/${encodeURIComponent(uuid)}/console/screenshot`,
  queryKey: ['virtual-machines', 'screenshot', hostId, uuid]
})

/** The monitor of a virtual machine tile: its screen or icon, lit while it runs and dark while it is off. */
export function VirtualMachineMonitor({
  state,
  icon,
  statusText,
  tone,
  screen = null,
  morph = null
}: {
  state: VirtualMachineSummary['state']
  icon: string | null | undefined
  statusText: string
  tone: MachineStateTone
  /** The machine whose screen covers the icon while it runs; null for one whose screen the viewer may not see. */
  screen?: VirtualMachineScreenSource | null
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
          media={frameState === 'live' && screen ? <MachineScreen {...screenOf(screen)} /> : undefined}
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
