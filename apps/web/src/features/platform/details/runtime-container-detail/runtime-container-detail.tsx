'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { getBff } from '@/lib/http/bff'
import { containerResourceHref } from '@/shared/model/container-resource-href'
import { isContainerRunning } from '@/shared/model/platform/container-state'
import { resourceMachineHref } from '@/shared/model/platform/resource-machine'
import { useMarkIdentity } from '@/shared/ui/document-identity'
import { LiveResourcesSection } from '@/shared/ui/platform/live-resources/live-resources-section'
import { readContainerInspect } from '../inspect/docker-inspect'
import { DockerInspectView } from '../inspect/docker-inspect-view'
import { ContainerActionDialog } from './container-action-dialog'
import {
  ContainerDetailProvider,
  useContainerDetailContext,
  useContainerDetailControllerContext
} from './container-detail-context'
import { ContainerDetailLayout } from './container-detail-layout'
import { ContainerLogsSection } from './container-logs-section'
import { ContainerOverviewContent } from './container-overview-section'
import { ContainerResourceHeader } from './container-resource-header'
import { ContainerTerminalSection } from './terminal/container-terminal-section'
import type { ActionResult } from '@/shared/actions/action-result'
import type { FirewallPolicyApplication } from '@/shared/contracts/application'
import type {
  PlatformContainerDetails,
  PlatformContainerLog,
  PlatformContainerStats,
  PlatformContainerSummary,
  PlatformNetworkDetails
} from '@/shared/contracts/platform'

type RuntimeContainerDetailProps = {
  hostId: string
  /** Named only when there is more than one Docker host. */
  hostName?: string | null
} & (
  | {
      view: 'overview' | 'inspect'
      details: PlatformContainerDetails
      networks?: PlatformNetworkDetails[]
      egress?: FirewallPolicyApplication | null
    }
  | { view: 'logs'; summary: PlatformContainerSummary; pendingLogs?: Promise<ActionResult<PlatformContainerLog>> }
  | { view: 'terminal'; summary: PlatformContainerSummary }
)

const NotRunningNotice = ({ hostId, details }: { hostId: string; details: PlatformContainerDetails }) => {
  const t = useTranslations('platformDetails.container.notRunning')
  const { container } = details
  const never = container.state === 'created'
  return (
    <Notice
      tone='info'
      title={never ? t('neverStarted') : t('stateTitle', { state: container.state })}
      description={container.applicationId ? t('deviceDescription') : t('description')}
      actions={
        <>
          {never ? null : (
            <Button
              asChild
              variant='ghost'
              size='sm'
            >
              <Link href={containerResourceHref({ hostId, id: container.id }, 'logs')}>{t('viewLogs')}</Link>
            </Button>
          )}
          {container.applicationId ? (
            <Button
              asChild
              variant='secondary'
              size='sm'
            >
              <Link href={resourceMachineHref(container.labels, container.applicationId)}>{t('openDevice')}</Link>
            </Button>
          ) : null}
        </>
      }
    />
  )
}

const DetailActionDialog = () => {
  const { container } = useContainerDetailContext()
  const { pendingAction, isActing, forceRemove, setForceRemove, setPendingAction, runAction } =
    useContainerDetailControllerContext()
  return (
    <ContainerActionDialog
      action={pendingAction}
      name={container.names[0] ?? container.shortId}
      pending={isActing}
      forceRemove={forceRemove}
      onForceRemoveChange={setForceRemove}
      onConfirm={() => void runAction()}
      onClose={() => setPendingAction(null)}
    />
  )
}

export const RuntimeContainerDetail = (props: RuntimeContainerDetailProps) => {
  const { hostId, hostName = null, view } = props
  const container = 'details' in props ? props.details.container : props.summary.container
  const startedAt = 'details' in props ? readContainerInspect(props.details.inspect).startedAt : props.summary.startedAt
  const resource = { hostId, id: container.id }
  useMarkIdentity('docker')

  return (
    <ContainerDetailProvider
      hostId={hostId}
      hostName={hostName}
      container={container}
      startedAt={startedAt}
    >
      <ContainerDetailLayout
        header={<ContainerResourceHeader view={view} />}
        hostId={hostId}
        id={container.id}
        view={view}
      >
        {view === 'logs' ? (
          <ContainerLogsSection
            key={container.id}
            container={resource}
            containerName={container.names[0]}
            running={isContainerRunning(container)}
            pendingLogs={props.pendingLogs}
          />
        ) : null}
        {view === 'terminal' ? <ContainerTerminalSection {...props.summary} /> : null}
        {view === 'overview' ? (
          <>
            {isContainerRunning(container) ? (
              <LiveResourcesSection
                queryKey={['orchestrator', 'containers', hostId, container.id, 'stats']}
                readStats={signal =>
                  getBff<PlatformContainerStats>(
                    `/api/bff/platform/containers/${encodeURIComponent(container.id)}/stats?host=${encodeURIComponent(hostId)}`,
                    signal
                  )
                }
              />
            ) : (
              <NotRunningNotice
                hostId={hostId}
                details={props.details}
              />
            )}
            <ContainerOverviewContent
              hostId={hostId}
              details={props.details}
              networks={props.networks ?? []}
              egress={props.egress ?? null}
            />
          </>
        ) : null}
        {view === 'inspect' ? (
          <DockerInspectView
            resource='container'
            value={props.details.inspect}
          />
        ) : null}
      </ContainerDetailLayout>

      <DetailActionDialog />
    </ContainerDetailProvider>
  )
}
