import { containerWorkspaceViews } from '@/shared/model/machines/container-workspace'
import type { ContainerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'

/** The sections an account may open. Whoever only watches a container does not reach its files. */
export const containerWorkspaceViewsFor = ({ control }: Pick<ContainerWorkspaceAbilities, 'control'>) =>
  containerWorkspaceViews.filter(view => view !== 'files' || control)
