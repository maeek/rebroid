import { containerWorkspaceViews, type ContainerWorkspaceView } from '@/shared/model/machines/container-workspace'
import type { ContainerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'

/** The sections an account may open. Whoever only watches a container does not reach its files. */
export const containerWorkspaceViewsFor = (
  { control }: Pick<ContainerWorkspaceAbilities, 'control'>,
  workflows: boolean
) => {
  const allowed: Record<ContainerWorkspaceView, boolean> = { overview: true, workflows, files: control }
  return containerWorkspaceViews.filter(view => allowed[view])
}
