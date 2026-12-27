'use client'

import { useRouteSection } from '@/hooks/use-route-section'
import { remoteDesktopPage, remoteDesktopViews } from '@/shared/model/machines/remote-desktop'
import { ConsolePlayerSkeleton } from '@/shared/ui/console-player/console-player-skeleton'
import { MachinePageLayout } from '@/shared/ui/device-page/machine-page-layout'
import { RemoteDesktopSectionSkeleton } from './remote-desktop-section-skeleton'
import { useRemoteDesktopPageLabels } from './use-remote-desktop-page-labels'

/** The frame of a remote desktop's page with skeletons for its screen and the section the address opens. */
export const RemoteDesktopLoading = () => {
  const view = useRouteSection(remoteDesktopViews)
  return (
    <MachinePageLayout
      page={remoteDesktopPage(view)}
      labels={useRemoteDesktopPageLabels(view)}
      sections={[]}
      // Most connections are not SSH, and only those have more than one section.
      loadingSections={view === 'files' ? 2 : 1}
      view={view}
      viewer={<ConsolePlayerSkeleton />}
    >
      <RemoteDesktopSectionSkeleton view={view} />
    </MachinePageLayout>
  )
}
