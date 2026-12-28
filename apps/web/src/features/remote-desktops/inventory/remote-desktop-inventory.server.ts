import 'server-only'
import { loadMachineInventory } from '@/server/orchestrator/machine-inventory'
import { remoteDesktopsClient } from '@/server/orchestrator/remote-desktops/client'
import { remoteDesktopAbilities } from '@/shared/permissions/remote-desktops'
import type { RemoteDesktopInventory } from './remote-desktop-inventory'
import type { getCurrentUserContext } from '@/server/orchestrator/current-user'

/** Reads the remote desktops the Machines list shows. Never throws. */
export const loadRemoteDesktopInventory = (
  user: Awaited<ReturnType<typeof getCurrentUserContext>>
): Promise<RemoteDesktopInventory> =>
  loadMachineInventory(user, {
    abilities: remoteDesktopAbilities(user.permissions, user.isPlatformAdmin),
    feature: 'feature.remote-desktops',
    read: caller => remoteDesktopsClient.list(caller),
    ownersOf: ({ remoteDesktops }) => remoteDesktops.map(({ ownerUserId }) => ownerUserId)
  })
