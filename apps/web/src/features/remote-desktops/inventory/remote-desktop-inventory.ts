import type { RemoteDesktop, RemoteDesktops } from '@/shared/contracts/remote-desktops'
import type { MachineInventoryRead } from '@/shared/model/machines/machine-inventory-read'
import type { RemoteDesktopAbilities } from '@/shared/permissions/remote-desktops'

export type RemoteDesktopInventory = MachineInventoryRead<RemoteDesktopAbilities, RemoteDesktops>

/** A remote desktop as the Machines list holds it. */
export type RemoteDesktopListItem = {
  kind: 'remote'
  id: string
  name: string
  ownerUserId: string
  ownerDisplayName: string | null
  desktop: RemoteDesktop
}

export const toRemoteDesktopListItems = (
  desktops: readonly RemoteDesktop[],
  ownerNames: Readonly<Record<string, string>> = {}
): RemoteDesktopListItem[] =>
  desktops.map(desktop => ({
    kind: 'remote',
    id: desktop.id,
    name: desktop.name,
    ownerUserId: desktop.ownerUserId,
    ownerDisplayName: ownerNames[desktop.ownerUserId] ?? null,
    desktop
  }))
