import type { ContainerWorkspace, WorkspaceTemplate } from '@/shared/contracts/container-workspaces'

/** Why nothing can start from a template now, as `containerWorkspaces.create.blocked.*` says it. */
const blockOf = ({ management, needsFirewall }: WorkspaceTemplate): 'unreadable' | 'firewall' | null => {
  if (management && management.settings === null) return 'unreadable'
  return needsFirewall ? 'firewall' : null
}

/**
 * The container that opens for a template. A running one comes first, then the one that changed last. One that is being
 * deleted has nothing to open.
 */
const openable = (own: readonly ContainerWorkspace[]) =>
  own
    .filter(({ state }) => state !== 'removing')
    .toSorted(
      (a, b) => Number(b.state === 'running') - Number(a.state === 'running') || b.updatedAt.localeCompare(a.updatedAt)
    )
    .at(0)

/** What an account can do with a template, by the containers it has from it. */
export const templateStart = (template: WorkspaceTemplate, own: readonly ContainerWorkspace[]) => {
  const blocked = blockOf(template)
  return {
    blocked,
    existing: openable(own),
    mayStart: blocked === null && own.length < template.containersPerUser
  }
}
