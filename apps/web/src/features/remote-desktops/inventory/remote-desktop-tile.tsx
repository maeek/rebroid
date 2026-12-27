'use client'

import type { ComponentProps } from 'react'
import { remoteDesktopHref } from '@/shared/model/machines/remote-desktop'
import { DesktopFrame } from '@/shared/ui/desktop-frame/desktop-frame'
import { DeviceStage } from '@/shared/ui/device-frame/device-frame'
import { machineColors } from '@/shared/ui/machine-icon/machine-color'
import { MachineIconGlyph } from '@/shared/ui/machine-icon/machine-icon'
import { MachineTile } from '@/shared/ui/machine-tile/machine-tile'
import type { RemoteDesktopListItem } from './remote-desktop-inventory'

/** A remote desktop in the gallery: a monitor without a state, its name, how it is reached and when it was opened. */
export const RemoteDesktopTile = ({
  item,
  ...tile
}: { item: RemoteDesktopListItem } & Pick<
  ComponentProps<typeof MachineTile>,
  'caption' | 'note' | 'identifier' | 'groups' | 'quickAction' | 'selection' | 'onSelect'
>) => (
  <MachineTile
    {...tile}
    id={item.id}
    name={item.name}
    href={remoteDesktopHref(item.id)}
    monitor={
      <DeviceStage>
        <DesktopFrame
          state='idle'
          tint={machineColors(item.desktop)?.background}
        >
          <MachineIconGlyph
            icon={null}
            className='size-7'
            stroke={1.5}
          />
        </DesktopFrame>
      </DeviceStage>
    }
  />
)
