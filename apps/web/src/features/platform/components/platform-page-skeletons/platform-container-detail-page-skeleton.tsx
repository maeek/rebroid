'use client'

import { usePathname } from 'next/navigation'
import { readContainerResourceView, type ContainerResourceView } from '@/shared/model/container-resource-href'
import { DockerInspectView } from '../../details/inspect/docker-inspect-view'
import { ContainerConfigurationLoading } from '../../details/runtime-container-detail/container-configuration-section'
import { ContainerDetailLayout } from '../../details/runtime-container-detail/container-detail-layout'
import { ContainerLogsContent } from '../../details/runtime-container-detail/container-logs-section'
import { ContainerNetworksLoading } from '../../details/runtime-container-detail/container-networks-section'
import { ContainerOverviewLoading } from '../../details/runtime-container-detail/container-overview-section'
import { ContainerProcessesContent } from '../../details/runtime-container-detail/container-processes-section'
import { ContainerResourceHeading } from '../../details/runtime-container-detail/container-resource-header'
import { ContainerStorageLoading } from '../../details/runtime-container-detail/container-storage-section'
import { ContainerTerminalContent } from '../../details/runtime-container-detail/terminal/container-terminal-section'
import { useSeenResource } from '../../hooks/use-seen-resource'
import type { OnDockerHost, PlatformContainer } from '@/shared/contracts/platform'

export const RuntimeContainerDetailPageLoading = ({ view: givenView }: { view?: ContainerResourceView }) => {
  // /admin/docker/containers/[hostId]/[id], and the section.
  const segments = usePathname().split('/')
  const section = readContainerResourceView(segments[6])
  const view = givenView ?? section
  const seen = useSeenResource<OnDockerHost<PlatformContainer>>('containers', (container, id) => container.id === id)
  return (
    <ContainerDetailLayout
      header={
        <ContainerResourceHeading
          view={view}
          container={seen?.row}
          hostId={seen?.hostId}
          hostName={seen?.hostName}
        />
      }
      hostId={seen?.hostId}
      id={seen?.id}
      view={view}
    >
      {view === 'logs' ? <ContainerLogsContent loading /> : null}
      {view === 'processes' ? <ContainerProcessesContent /> : null}
      {view === 'terminal' ? <ContainerTerminalContent loading /> : null}
      {view === 'networks' ? <ContainerNetworksLoading /> : null}
      {view === 'storage' ? <ContainerStorageLoading /> : null}
      {view === 'configuration' ? <ContainerConfigurationLoading /> : null}
      {view === 'inspect' ? (
        <DockerInspectView
          resource='container'
          value={null}
          loading
        />
      ) : null}
      {view === 'overview' ? <ContainerOverviewLoading /> : null}
    </ContainerDetailLayout>
  )
}
