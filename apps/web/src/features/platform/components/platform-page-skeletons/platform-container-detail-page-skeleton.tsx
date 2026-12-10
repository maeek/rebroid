'use client'

import { Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { readContainerResourceView, type ContainerResourceView } from '@/shared/model/container-resource-href'
import { DockerInspectView } from '../../details/inspect/docker-inspect-view'
import { ContainerDetailLayout } from '../../details/runtime-container-detail/container-detail-layout'
import { ContainerLogsContent } from '../../details/runtime-container-detail/container-logs-section'
import { ContainerOverviewLoading } from '../../details/runtime-container-detail/container-overview-section'
import { ContainerResourceHeading } from '../../details/runtime-container-detail/container-resource-header'
import { ContainerTerminalContent } from '../../details/runtime-container-detail/terminal/container-terminal-section'

export const RuntimeContainerDetailPageLoading = () => (
  <Suspense fallback={<ContainerLoadingContent />}>
    <ContainerRouteLoading />
  </Suspense>
)

const ContainerRouteLoading = () => (
  <ContainerLoadingContent view={readContainerResourceView(useSearchParams().get('view'))} />
)

const ContainerLoadingContent = ({ view = 'overview' }: { view?: ContainerResourceView }) => (
  <ContainerDetailLayout
    header={<ContainerResourceHeading />}
    view={view}
  >
    {view === 'logs' ? <ContainerLogsContent loading /> : null}
    {view === 'terminal' ? <ContainerTerminalContent loading /> : null}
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
