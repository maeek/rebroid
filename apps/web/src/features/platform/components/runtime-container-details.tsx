'use client'

import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Skeleton } from '@/components/ui/skeleton'
import { useFormatters } from '@/lib/use-formatters'
import { containerResourceHref, networkHref } from '@/shared/model/container-resource-href'
import { isContainerRunning } from '@/shared/model/platform/container-state'
import { glanceUrl } from '@/shared/model/platform/glance-url'
import {
  DataGridDetailsFact,
  DataGridDetailsFacts,
  DataGridDetailsFailed,
  DataGridDetailsItem,
  DataGridDetailsList,
  DataGridDetailsLoading,
  DataGridDetailsSection
} from '@/shared/ui/data-grid/data-grid-details'
import { useDetailsRead } from '@/shared/ui/data-grid/use-details-read'
import { parseLogLine } from '@/shared/ui/logs/ansi-log-output'
import { ResourceLink } from '@/shared/ui/resource-link'
import { containerLogsQuery } from '../details/runtime-container-detail/container-logs-section'
import { volumeHref } from './runtime-volumes-section-model'
import type { OnDockerHost, PlatformContainer } from '@/shared/contracts/platform'
import type { ContainerGlance } from '@/shared/contracts/platform-glance'

type GlanceProps = {
  container: OnDockerHost<PlatformContainer>
  glance: ContainerGlance | undefined
  failed: boolean
}

const linesShown = 12
const followIntervalMs = 5_000

/** The newest lines of the log. The page has the rest. */
const LatestLines = ({ container }: { container: OnDockerHost<PlatformContainer> }) => {
  const t = useTranslations('platform.containers.details')
  const { data, error } = useQuery({
    ...containerLogsQuery(container, 100, null),
    refetchInterval: isContainerRunning(container) ? followIntervalMs : false
  })
  if (!data && !error) return <Skeleton className='h-40 w-full' />
  if (!data) return <p className='text-sm text-foreground-muted'>{t('logFailed')}</p>
  const lines = data.entries.slice(-linesShown)
  if (!lines.length) return <p className='text-sm text-foreground-muted'>{t('logEmpty')}</p>
  return (
    <ol className='grid min-w-0 gap-1 rounded-control bg-surface-band/65 p-3 font-mono text-xs/5'>
      {lines.map((line, index) => (
        <li
          key={index}
          className='line-clamp-3 min-w-0 [overflow-wrap:anywhere]'
        >
          {parseLogLine(line.text).map((segment, position) => (
            <span
              key={position}
              style={segment.style}
            >
              {segment.content}
            </span>
          ))}
        </li>
      ))}
    </ol>
  )
}

const Runtime = ({ container, glance, failed }: GlanceProps) => {
  const t = useTranslations('platform.containers.details')
  const tOverview = useTranslations('platformDetails.container.overview')
  const tHealth = useTranslations('platformDetails.container.health')
  const formatters = useFormatters()
  const running = isContainerRunning(container)
  const limits = [
    glance?.cpuLimit ? tOverview('cpuLimit', { cpus: formatters.number(glance.cpuLimit) }) : null,
    glance?.memoryLimitBytes
      ? tOverview('memoryLimit', { memory: formatters.memorySize(glance.memoryLimitBytes) })
      : null
  ].filter(Boolean)
  const restartPolicy = () => {
    const policy = glance?.restartPolicy
    if (!policy || policy.name === 'no') return tOverview('restartPolicy.no')
    if (!policy.maximumRetries) return policy.name
    return tOverview('restartPolicy.withRetries', { name: policy.name, count: policy.maximumRetries })
  }
  return (
    <DataGridDetailsSection title={t('runtime')}>
      {glance || failed ? null : <DataGridDetailsLoading rows={4} />}
      {failed ? <DataGridDetailsFailed /> : null}
      <DataGridDetailsFacts>
        {glance?.error ? (
          <DataGridDetailsFact label={tOverview('lastError')}>
            <span className='text-danger'>{glance.error}</span>
          </DataGridDetailsFact>
        ) : null}
        {glance?.outOfMemory && !running ? (
          <DataGridDetailsFact label={tOverview('exitCode')}>
            {glance.exitCode} · <span className='text-danger'>{tOverview('outOfMemory')}</span>
          </DataGridDetailsFact>
        ) : null}
        {running && glance?.startedAt ? (
          <DataGridDetailsFact label={tOverview('started')}>
            {formatters.dateTime(glance.startedAt)}
          </DataGridDetailsFact>
        ) : null}
        {!running && glance?.finishedAt ? (
          <DataGridDetailsFact label={tOverview('finished')}>
            {formatters.dateTime(glance.finishedAt)}
          </DataGridDetailsFact>
        ) : null}
        {glance?.health?.failingStreak && running ? (
          <DataGridDetailsFact label={tHealth('failures')}>
            {tHealth('failuresOfAllowed', { count: glance.health.failingStreak, retries: glance.health.retries })}
          </DataGridDetailsFact>
        ) : null}
        {glance ? (
          <>
            <DataGridDetailsFact label={tOverview('restartPolicy.label')}>
              {restartPolicy()}
              {glance.restartCount ? (
                <span className='block text-xs text-foreground-muted'>
                  {tOverview('restartPolicy.restarts', { count: glance.restartCount })}
                </span>
              ) : null}
            </DataGridDetailsFact>
            <DataGridDetailsFact label={tOverview('limits')}>
              {limits.join(' · ') || tOverview('noLimits')}
            </DataGridDetailsFact>
          </>
        ) : null}
        <DataGridDetailsFact label={t('created')}>{formatters.dateTime(container.createdAt)}</DataGridDetailsFact>
        <DataGridDetailsFact label={t('command')}>
          <code className='text-xs'>{container.command}</code>
        </DataGridDetailsFact>
      </DataGridDetailsFacts>
    </DataGridDetailsSection>
  )
}

/** The list names the networks, so they are there before their addresses. */
const Networks = ({ container, glance, failed }: GlanceProps) => {
  const t = useTranslations('platformDetails.container.overview')
  if (container.networks.length === 0) return null
  const address = (network: string) => {
    if (!glance) return failed ? null : <Skeleton className='h-4 w-24' />
    if (glance.networkMode === 'host') return t('hostAddress')
    const endpoint = glance.endpoints.find(candidate => candidate.network === network)
    const value = endpoint?.ipAddress ?? endpoint?.ipv6Address
    if (value) return <span className='font-mono text-xs'>{value}</span>
    return isContainerRunning(container) ? t('noAddress') : t('addressWhenRunning')
  }
  return (
    <DataGridDetailsSection title={t('networks')}>
      <DataGridDetailsList items={container.networks}>
        {network => (
          <DataGridDetailsItem
            key={network}
            aside={address(network)}
          >
            <ResourceLink href={networkHref({ hostId: container.hostId, id: network })}>{network}</ResourceLink>
          </DataGridDetailsItem>
        )}
      </DataGridDetailsList>
    </DataGridDetailsSection>
  )
}

const Storage = ({ container, glance, failed }: GlanceProps) => {
  const t = useTranslations('platformDetails.container.storage')
  if (failed) return null
  const source = ({ type, source: from, anonymous }: ContainerGlance['mounts'][number]) => {
    if (type !== 'volume' || !from) return from ?? t('types.tmpfs')
    return (
      <>
        <ResourceLink href={volumeHref({ hostId: container.hostId, name: from })}>
          {anonymous ? from.slice(0, 12) : from}
        </ResourceLink>
        {anonymous ? ` · ${t('anonymous')}` : null}
      </>
    )
  }
  return (
    <DataGridDetailsSection title={t('title')}>
      {glance ? null : <DataGridDetailsLoading rows={2} />}
      {glance?.mounts.length === 0 ? <p className='text-sm text-foreground-muted'>{t('empty')}</p> : null}
      {glance?.mounts.length ? (
        <DataGridDetailsList items={glance.mounts}>
          {mount => (
            <DataGridDetailsItem
              key={mount.destination}
              detail={source(mount)}
              aside={mount.writable ? null : t('readOnly')}
            >
              <span className='font-mono text-xs'>{mount.destination}</span>
            </DataGridDetailsItem>
          )}
        </DataGridDetailsList>
      ) : null}
    </DataGridDetailsSection>
  )
}

/** What the columns of the list do not say about a container. */
export const RuntimeContainerDetails = ({ container }: { container: OnDockerHost<PlatformContainer> }) => {
  const t = useTranslations('platform.containers.details')
  const { data: glance, failed } = useDetailsRead<ContainerGlance>(glanceUrl('containers', container), container.state)
  const read = { container, glance, failed }
  return (
    <>
      <DataGridDetailsSection title={t('latestLines')}>
        <LatestLines container={container} />
        <ResourceLink
          href={containerResourceHref(container, 'logs')}
          className='justify-self-start text-sm'
        >
          {t('allLogs')}
        </ResourceLink>
      </DataGridDetailsSection>
      <Runtime {...read} />
      <Networks {...read} />
      <Storage {...read} />
    </>
  )
}
