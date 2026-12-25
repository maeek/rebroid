import type { RemoteDesktop, RemoteDesktops } from '@/shared/contracts/remote-desktops'
import type { RemoteDesktopAbilities } from '@/shared/permissions/remote-desktops'

/** What the server read of remote desktops for the Machines list. A failure never fails the page. */
export type RemoteDesktopInventory =
  /** The account may not see them, or the feature is off: the list says nothing about them. */
  | { status: 'hidden' }
  | { status: 'unavailable'; abilities: RemoteDesktopAbilities }
  | {
      status: 'ready'
      abilities: RemoteDesktopAbilities
      list: RemoteDesktops
      /** Owner names by user id, read for administrators only. */
      ownerNames: Record<string, string>
    }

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
