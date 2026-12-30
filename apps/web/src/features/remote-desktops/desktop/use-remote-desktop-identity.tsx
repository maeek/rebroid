'use client'

import type { ReactNode } from 'react'
import { remoteDesktopAddress } from '@/shared/model/machines/remote-desktop'
import { headingTileClassName, type MachinePageIdentity } from '@/shared/ui/device-page/machine-page-layout'
import { MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'
import { useProtocolName } from '../use-protocol-name'
import type { RemoteDesktop } from '@/shared/contracts/remote-desktops'

/** The heading of a remote desktop's page: its icon, name, protocol and address. */
export const useRemoteDesktopIdentity = () => {
  const protocolName = useProtocolName()
  return (desktop: RemoteDesktop, refresh: ReactNode): MachinePageIdentity => {
    const { id, name, color } = desktop
    const kind = protocolName(desktop.protocol)
    return {
      key: id,
      name,
      icon: 'desktop',
      color: color ?? null,
      tile: {
        heading: (
          <MachineIconTile
            icon='desktop'
            name={name}
            color={color}
            className={headingTileClassName}
            glyphClassName='size-7'
          />
        ),
        compact: (
          <MachineIconTile
            icon='desktop'
            name={name}
            color={color}
            compact
          />
        )
      },
      badge: <span>{kind}</span>,
      textBadge: <span className='truncate text-2xs/3 text-foreground-muted'>{kind}</span>,
      detail: remoteDesktopAddress(desktop),
      refresh
    }
  }
}
