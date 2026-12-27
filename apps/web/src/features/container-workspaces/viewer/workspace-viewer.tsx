'use client'

import { useWorkspaceScreen } from '../workspace/use-workspace-screen'
import type { ContainerWorkspace, WorkspaceTemplate } from '@/shared/contracts/container-workspaces'
import type { ContainerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'

/** The screen of a container alone. While it does not run, its window says why and starts it. */
export const WorkspaceViewer = (props: {
  initial: ContainerWorkspace
  templates: readonly WorkspaceTemplate[] | null
  abilities: ContainerWorkspaceAbilities
  administrator: boolean
}) => useWorkspaceScreen(props).screen
