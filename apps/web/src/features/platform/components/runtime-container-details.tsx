'use client'

import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Skeleton } from '@/components/ui/skeleton'
import { containerResourceHref } from '@/shared/model/container-resource-href'
import { isContainerRunning } from '@/shared/model/platform/container-state'
import { DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import {
  DataGridDetailsFact,
  DataGridDetailsFacts,
  DataGridDetailsSection
} from '@/shared/ui/data-grid/data-grid-details'
import { parseLogLine } from '@/shared/ui/logs/ansi-log-output'
import { ResourceLink } from '@/shared/ui/resource-link'
import { containerLogsQuery } from '../details/runtime-container-detail/container-logs-section'
import type { OnDockerHost, PlatformContainer } from '@/shared/contracts/platform'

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

/** What the columns of the list do not say about a container. */
export const RuntimeContainerDetails = ({ container }: { container: OnDockerHost<PlatformContainer> }) => {
  const t = useTranslations('platform.containers.details')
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
      <DataGridDetailsSection title={t('origin')}>
        <DataGridDetailsFacts>
          <DataGridDetailsFact label={t('created')}>
            <DataGridTime value={container.createdAt} />
          </DataGridDetailsFact>
          <DataGridDetailsFact label={t('command')}>
            <code className='text-xs'>{container.command}</code>
          </DataGridDetailsFact>
        </DataGridDetailsFacts>
      </DataGridDetailsSection>
    </>
  )
}
