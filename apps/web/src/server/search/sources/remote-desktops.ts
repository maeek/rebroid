import 'server-only'
import { readWhileOn } from '@/server/orchestrator/features'
import { remoteDesktopsClient } from '@/server/orchestrator/remote-desktops/client'
import { getVisibleOwnerDisplayNames } from '@/server/users/owner-display-names'
import { virtualMachineSearchArtwork } from '@/shared/contracts/workspace-search'
import { remoteDesktopAddress, remoteDesktopHref } from '@/shared/model/machines/remote-desktop'
import { remoteDesktopAbilities } from '@/shared/permissions/remote-desktops'
import type { WorkspaceSearchSource } from '../source'
import type { RemoteDesktops } from '@/shared/contracts/remote-desktops'
import type { WorkspaceSearchCandidate } from '@/shared/contracts/workspace-search'

const noDesktops: RemoteDesktops = { remoteDesktops: [], available: true }

export const remoteDesktopsSource: WorkspaceSearchSource = {
  area: 'Remote desktops',
  allowed: user => remoteDesktopAbilities(user.permissions, user.isPlatformAdmin).view,
  read: async (user, text) => {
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
    const owners = getVisibleOwnerDisplayNames(user, [...new Set(remoteDesktops.map(({ ownerUserId }) => ownerUserId))])
    return remoteDesktops.map((desktop): WorkspaceSearchCandidate => {
      const { id, name, protocol, ownerUserId } = desktop
      const address = remoteDesktopAddress(desktop)
      return {
        area: 'Remote desktops',
        id,
        artwork: virtualMachineSearchArtwork(null, desktop.color),
        title: name,
        href: remoteDesktopHref(id),
        detail: `${protocol.toUpperCase()} · ${address}`,
        fields: [
          [text.t('fields.address'), address],
          [text.t('fields.owner'), owners.get(ownerUserId)]
        ]
      }
    })
  }
}
