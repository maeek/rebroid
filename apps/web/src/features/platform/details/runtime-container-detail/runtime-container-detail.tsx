'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { getBff } from '@/lib/http/bff'
import { containerResourceHref } from '@/shared/model/container-resource-href'
import { isContainerRunning } from '@/shared/model/platform/container-state'
import { pagePath } from '@/shared/navigation/path'
import { useMarkIdentity } from '@/shared/ui/document-identity'
import { LiveResourcesSection } from '@/shared/ui/platform/live-resources/live-resources-section'
import { readContainerInspect } from '../inspect/docker-inspect'
import { DockerInspectView } from '../inspect/docker-inspect-view'
import { ContainerActionDialog } from './container-action-dialog'
import { ContainerDetailProvider } from './container-detail-context'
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

type RuntimeContainerDetailProps =
  | {
      view: 'overview' | 'inspect'
      details: PlatformContainerDetails
      networks?: PlatformNetworkDetails[]
      egress?: FirewallPolicyApplication | null
    }
  | { view: 'logs'; summary: PlatformContainerSummary; pendingLogs?: Promise<ActionResult<PlatformContainerLog>> }
  | { view: 'terminal'; summary: PlatformContainerSummary }

const NotRunningNotice = ({ details }: { details: PlatformContainerDetails }) => {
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
              <Link href={containerResourceHref(container.id, 'logs')}>{t('viewLogs')}</Link>
            </Button>
          )}
          {container.applicationId ? (
            <Button
              asChild
              variant='secondary'
              size='sm'
            >
              <Link href={pagePath('/machines/android/[slug]', { slug: container.applicationId })}>
                {t('openDevice')}
              </Link>
            </Button>
          ) : null}
        </>
      }
    />
  )
}

export const RuntimeContainerDetail = (props: RuntimeContainerDetailProps) => {
  const { view } = props
  const container = 'details' in props ? props.details.container : props.summary.container
  const startedAt = 'details' in props ? readContainerInspect(props.details.inspect).startedAt : props.summary.startedAt
  useMarkIdentity('docker')

  return (
    <ContainerDetailProvider
      container={container}
      startedAt={startedAt}
    >
      <ContainerDetailLayout
        header={<ContainerResourceHeader view={view} />}
        id={container.id}
        view={view}
      >
        {view === 'logs' ? (
          <ContainerLogsSection
            key={container.id}
            containerId={container.id}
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
                queryKey={['orchestrator', 'containers', container.id, 'stats']}
                readStats={signal =>
                  getBff<PlatformContainerStats>(
                    `/api/bff/platform/containers/${encodeURIComponent(container.id)}/stats`,
                    signal
                  )
                }
              />
            ) : (
              <NotRunningNotice details={props.details} />
            )}
            <ContainerOverviewContent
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

      <ContainerActionDialog />
    </ContainerDetailProvider>
  )
}
