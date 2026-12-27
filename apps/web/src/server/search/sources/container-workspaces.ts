import { getTranslations } from 'next-intl/server'
import 'server-only'
import { containerWorkspacesClient } from '@/server/orchestrator/container-workspaces/client'
import { readWhileOn } from '@/server/orchestrator/features'
import { getVisibleOwnerDisplayNames } from '@/server/users/owner-display-names'
import { containerWorkspaceSearchArtwork } from '@/shared/contracts/workspace-search'
import { containerWorkspaceCondition, containerWorkspaceHref } from '@/shared/model/machines/container-workspace'
import { IncompleteSearchError } from '@/shared/model/workspace-search'
import { containerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'
import type { WorkspaceSearchSource } from '../source'
import type { ContainerWorkspaces } from '@/shared/contracts/container-workspaces'
import type { WorkspaceSearchCandidate } from '@/shared/contracts/workspace-search'

const noWorkspaces: ContainerWorkspaces = { workspaces: [] }

export const containerWorkspacesSource: WorkspaceSearchSource = {
  area: 'Container workspaces',
  allowed: user => containerWorkspaceAbilities(user.permissions, user.isPlatformAdmin).view,
  read: async (user, text) => {
    const { workspaces, unavailable } = await readWhileOn(
      'feature.container-workspaces',
      () =>
        containerWorkspacesClient.list({
          userId: user.ownerUserId,
          scope: user.isPlatformAdmin ? 'all' : 'owner'
        }),
      noWorkspaces
    )
    const stateText = await getTranslations('containerWorkspaces.state')
    const owners = getVisibleOwnerDisplayNames(user, [
      ...new Set(workspaces.flatMap(({ ownerUserId }) => ownerUserId ?? []))
    ])
    const candidates = workspaces.map((workspace): WorkspaceSearchCandidate => {
      const { id, name, template, image, ownerUserId } = workspace
      const state = stateText(containerWorkspaceCondition(workspace))
      return {
        area: 'Container workspaces',
        id,
        artwork: containerWorkspaceSearchArtwork(image.id, workspace.color),
        title: name,
        href: containerWorkspaceHref(id),
        detail: `${state} · ${template?.name ?? image.name}`,
        state,
        fields: [
          [text.t('fields.image'), image.name],
          [text.t('fields.owner'), ownerUserId && owners.get(ownerUserId)]
        ]
      }
    })
    if (unavailable) throw new IncompleteSearchError(candidates)
    return candidates
  }
}
