'use client'

import { useMemo, type ReactNode } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { useRouteSection } from '@/hooks/use-route-section'
import { useSectionRefresh } from '@/hooks/use-section-refresh'
import { useStreamed } from '@/hooks/use-streamed'
import { containerResourceHref, containerResourceSections } from '@/shared/model/container-resource-href'
import { isContainerRunning } from '@/shared/model/platform/container-state'
import { resourceMachineHref } from '@/shared/model/platform/resource-machine'
import { useMarkIdentity } from '@/shared/ui/document-identity'
import { ContainerJobNotice } from '../container-edit/container-job-notice'
import { DuplicateContainerDialog } from '../container-edit/duplicate-container-dialog'
import { readContainerInspect } from '../inspect/docker-inspect'
import { DockerInspectView } from '../inspect/docker-inspect-view'
import { ContainerActionDialog } from './container-action-dialog'
import { ContainerConfigurationSection } from './container-configuration-section'
import {
  ContainerDetailProvider,
  useContainerDetailContext,
  useContainerDetailControllerContext
} from './container-detail-context'
import { ContainerDetailLayout } from './container-detail-layout'
import { ContainerLogsSection } from './container-logs-section'
import { ContainerNetworksSection } from './container-networks-section'
import { ContainerOverviewContent } from './container-overview-section'
import { ContainerProcessesSection } from './container-processes-section'
import { ContainerResourceHeader } from './container-resource-header'
import { ContainerStorageSection } from './container-storage-section'
import { ContainerUsageSection } from './container-usage-section'
import { RenameContainerDialog } from './rename-container-dialog'
import { ContainerTerminalSection } from './terminal/container-terminal-section'
import type { FirewallPolicyApplication } from '@/shared/contracts/application'
import type { PlatformContainerDetails, PlatformNetworkDetails } from '@/shared/contracts/platform'
import type { Streamed } from '@/shared/model/streamed'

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

const JobNotice = () => {
  const { job } = useContainerDetailControllerContext()
  return job ? <ContainerJobNotice job={job} /> : null
}

const DetailDialogs = () => {
  const { container } = useContainerDetailContext()
  const {
    pendingAction,
    isActing,
    forceRemove,
    setForceRemove,
    setPendingAction,
    runAction,
    renaming,
    closeRename,
    duplicating,
    closeDuplicate,
    refresh
  } = useContainerDetailControllerContext()
  return (
    <>
      <ContainerActionDialog
        action={pendingAction}
        name={container.names[0] ?? container.shortId}
        pending={isActing}
        forceRemove={forceRemove}
        onForceRemoveChange={setForceRemove}
        onConfirm={() => void runAction()}
        onClose={() => setPendingAction(null)}
      />
      <RenameContainerDialog
        target={renaming}
        onClose={closeRename}
        onRenamed={refresh}
      />
      <DuplicateContainerDialog
        target={duplicating}
        onClose={closeDuplicate}
        onCreated={refresh}
      />
    </>
  )
}

const noNetworks: PlatformNetworkDetails[] = []

/** The container's page. It shows the section the address names and stays mounted while that changes. */
export const RuntimeContainerDetail = ({
  hostId,
  hostName,
  details,
  networks,
  egress,
  canOpenTerminal = false,
  children
}: {
  hostId: string
  /** Named only when there is more than one Docker host. */
  hostName?: Streamed<string | null>
  details: PlatformContainerDetails
  /** For the other containers in the diagram of its networks. */
  networks?: Streamed<PlatformNetworkDetails[]>
  egress?: Streamed<FirewallPolicyApplication | null>
  /** Whether the account may open terminals and the container is on Rebroid's own host. */
  canOpenTerminal?: boolean
  /** What the route itself shows: nothing, or that the section does not exist. */
  children?: ReactNode
}) => {
  const { container } = details
  const { data: shownHostName = null } = useStreamed(hostName)
  const { data: networkDetails = noNetworks } = useStreamed(networks)
  const { data: policy = null } = useStreamed(egress)
  const inspect = useMemo(() => readContainerInspect(details.inspect), [details.inspect])
  const { startedAt } = inspect
  const view = useRouteSection(containerResourceSections)
  const running = isContainerRunning(container)
  const resource = { hostId, id: container.id }
  useMarkIdentity('docker')
  useSectionRefresh(view)

  return (
    <ContainerDetailProvider
      hostId={hostId}
      hostName={shownHostName}
      container={container}
      access={details.access}
      startedAt={startedAt}
    >
      <ContainerDetailLayout
        header={<ContainerResourceHeader view={view} />}
        hostId={hostId}
        id={container.id}
        view={view}
        terminal={canOpenTerminal}
      >
        <JobNotice />
        {view === 'logs' ? (
          <ContainerLogsSection
            key={container.id}
            container={resource}
            containerName={container.names[0]}
            running={running}
          />
        ) : null}
        {view === 'processes' ? (
          <ContainerProcessesSection
            key={container.id}
            container={resource}
            running={running}
          />
        ) : null}
        {view === 'terminal' && canOpenTerminal ? (
          <ContainerTerminalSection
            container={container}
            access={details.access}
            startedAt={startedAt}
          />
        ) : null}
        {view === 'overview' ? (
          <>
            {running ? null : (
              <NotRunningNotice
                hostId={hostId}
                details={details}
              />
            )}
            <ContainerUsageSection
              key={container.id}
              container={resource}
              running={running}
            />
            <ContainerOverviewContent
              hostId={hostId}
              details={details}
              inspect={inspect}
            />
          </>
        ) : null}
        {view === 'networks' ? (
          <ContainerNetworksSection
            hostId={hostId}
            details={details}
            inspect={inspect}
            networks={networkDetails}
            egress={policy}
          />
        ) : null}
        {view === 'storage' ? (
          <ContainerStorageSection
            hostId={hostId}
            inspect={inspect}
          />
        ) : null}
        {view === 'configuration' ? (
          <ContainerConfigurationSection
            container={container}
            inspect={inspect}
          />
        ) : null}
        {view === 'inspect' ? (
          <DockerInspectView
            resource='container'
            value={details.inspect}
          />
        ) : null}
        {children}
      </ContainerDetailLayout>

      <DetailDialogs />
    </ContainerDetailProvider>
  )
}
