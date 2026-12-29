'use client'

import { useRouteSection } from '@/hooks/use-route-section'
import { containerWorkspaceViews, type ContainerWorkspaceView } from '@/shared/model/machines/container-workspace'
import { ContainerFilesSection } from '../files/container-files-section'
import { WorkspaceDetails } from './workspace-details'
import { useWorkspaceFrame } from './workspace-frame'
import { WorkspaceSectionSkeleton } from './workspace-section-skeleton'
import { WorkspaceWorkflows } from './workspace-workflows'

/** The open section of a container's page, inside its frame. */
export const WorkspaceSection = ({ view }: { view: ContainerWorkspaceView }) => {
  const { workspace, catalog, abilities, owner, workflows, changeIdleLimit } = useWorkspaceFrame()
  if (view === 'files')
    return (
      <ContainerFilesSection
        workspace={workspace}
        canControl={abilities.control}
      />
    )
  if (view === 'workflows')
    return workflows ? (
      <WorkspaceWorkflows
        workspaceId={workspace.id}
        access={workflows}
      />
    ) : null
  return (
    <WorkspaceDetails
      workspace={workspace}
      catalog={catalog}
      owner={owner}
      onChangeIdleLimit={changeIdleLimit}
    />
  )
}

/** The section's skeleton while its page loads; the frame above it stays. */
export const WorkspaceSectionLoading = () => (
  <WorkspaceSectionSkeleton view={useRouteSection(containerWorkspaceViews)} />
)
