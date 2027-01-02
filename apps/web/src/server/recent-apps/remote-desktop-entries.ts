import 'server-only'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { readWhileOn } from '@/server/orchestrator/features'
import { remoteDesktopsClient } from '@/server/orchestrator/remote-desktops/client'
import {
  parseRemoteDesktopRecentId,
  remoteDesktopAddress,
  remoteDesktopHref
} from '@/shared/model/machines/remote-desktop'
import { virtualMachineTileSize } from '@/shared/model/machines/virtual-machine-links'
import { remoteDesktopAbilities } from '@/shared/permissions/remote-desktops'
import type { RecentApp } from '@/shared/contracts/recent-app'
import type { RemoteDesktops } from '@/shared/contracts/remote-desktops'

const noDesktops: RemoteDesktops = { remoteDesktops: [], available: true }

/**
 * The remote desktops among a user's recent visits. They have no status, so nothing takes them for running machines.
 * One the user can no longer see, a feature that is off and a read that fails all leave the entries out.
 */
export const listRecentRemoteDesktops = async (
  user: Awaited<ReturnType<typeof getCurrentUserContext>>,
  visits: ReadonlyArray<{ id: string; openedAt: number }>
): Promise<RecentApp[]> => {
  const targets = visits.flatMap(({ id, openedAt }) => {
    const desktopId = parseRemoteDesktopRecentId(id)
    return desktopId ? [{ id, openedAt, desktopId }] : []
  })
  const abilities = remoteDesktopAbilities(user.permissions, user.isPlatformAdmin)
  if (targets.length === 0 || !abilities.view) return []
  try {
    const { remoteDesktops } = await readWhileOn(
      'feature.remote-desktops',
      () =>
        remoteDesktopsClient.list({
          userId: user.ownerUserId,
          scope: user.isPlatformAdmin ? 'all' : 'owner',
          groupIds: user.groupIds
        }),
      noDesktops
    )
    return targets.flatMap(({ id, openedAt, desktopId }): RecentApp[] => {
      const desktop = remoteDesktops.find(candidate => candidate.id === desktopId)
      if (!desktop) return []
      return [
        {
          id,
          name: desktop.name,
          openedAt,
          href: remoteDesktopHref(desktopId),
          displaySize: virtualMachineTileSize,
          remote: { protocol: desktop.protocol, address: remoteDesktopAddress(desktop), color: desktop.color },
          machine: { kind: 'remote', target: desktop, abilities }
        }
      ]
    })
  } catch {
    return []
  }
}
