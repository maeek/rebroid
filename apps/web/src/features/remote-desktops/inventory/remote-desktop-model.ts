import { virtualMachineSearchArtwork } from '@/shared/contracts/workspace-search'
import { remoteDesktopAddress, remoteDesktopHref } from '@/shared/model/machines/remote-desktop'
import type { RemoteDesktopListItem } from './remote-desktop-inventory'
import type { InventoryModel } from '@/shared/model/machines/machine-inventory'

/** What the list asks of a remote desktop. Rebroid does not know whether the computer runs, so it has no status. */
export const remoteDesktopModel: InventoryModel<RemoteDesktopListItem> = {
  href: item => remoteDesktopHref(item.id),
  running: () => false,
  matchesStatus: () => false,
  matchesSearch: ({ name, ownerDisplayName, desktop }, search) =>
    [name, desktop.protocol, remoteDesktopAddress(desktop), desktop.connectsFrom.name, ownerDisplayName].some(text =>
      text?.toLocaleLowerCase().includes(search)
    ),
  artwork: ({ desktop }) => virtualMachineSearchArtwork(null, desktop.color),
  keywords: ({ desktop, ownerDisplayName }) => [desktop.protocol, remoteDesktopAddress(desktop), ownerDisplayName]
}
