'use client'

import { useRouteSection } from '@/hooks/use-route-section'
import { containerWorkspacePage, containerWorkspaceViews } from '@/shared/model/machines/container-workspace'
import { ConsolePlayerSkeleton } from '@/shared/ui/console-player/console-player-skeleton'
import { MachinePageLayout } from '@/shared/ui/device-page/machine-page-layout'
import { useWorkspacePageLabels } from './use-workspace-page-labels'
import { WorkspaceSectionSkeleton } from './workspace-section-skeleton'

/** The frame of a container's page with skeletons for its screen and the section the address opens. */
export const WorkspaceLoading = () => {
  const view = useRouteSection(containerWorkspaceViews)
  return (
    <MachinePageLayout
      page={containerWorkspacePage(view)}
      labels={useWorkspacePageLabels(view)}
      sections={[]}
      loadingSections={containerWorkspaceViews.length}
      view={view}
      viewer={<ConsolePlayerSkeleton />}
    >
      <WorkspaceSectionSkeleton view={view} />
    </MachinePageLayout>
  )
}
