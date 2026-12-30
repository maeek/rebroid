'use client'

import type { ReactNode } from 'react'
import { useRouteSection } from '@/hooks/use-route-section'
import { containerWorkspaceViews, type ContainerWorkspaceView } from '@/shared/model/machines/container-workspace'
import { ContainerFilesSection } from '../files/container-files-section'
import { WorkspaceDetails } from './workspace-details'
import { useWorkspaceFrame } from './workspace-frame'
import { containerWorkspaceViewsFor } from './workspace-views'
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

/**
 * The section that the address names, drawn by the frame that stays, so that a click on a tab shows it at once. The
 * page below it only checks once more whether the account may open it.
 */
export const WorkspaceRouteSection = ({ children }: { children: ReactNode }) => {
  const view = useRouteSection(containerWorkspaceViews)
  const { abilities, workflows } = useWorkspaceFrame()
  return (
    <>
      {containerWorkspaceViewsFor(abilities, workflows !== null).includes(view) ? (
        <WorkspaceSection view={view} />
      ) : null}
      {children}
    </>
  )
}
