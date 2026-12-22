'use client'

import { useId, type ReactNode } from 'react'
import { IconArrowRight } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { CopyButton } from '@/components/ui/copy-button'
import { Skeleton } from '@/components/ui/skeleton'
import { Surface } from '@/components/ui/surface'
import { useFormatters } from '@/lib/use-formatters'
import { cn } from '@/lib/utils'
import { pagePath } from '@/shared/navigation/path'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { Formatters } from '@/lib/formatters'
import type { SystemResources } from '@/shared/contracts/system-resources'
import type { SystemStats } from '@/shared/contracts/system-stats'

type DetailsTranslator = ReturnType<typeof useTranslations<'platformSystem.details'>>

const platformNames: Record<string, string> = { darwin: 'macOS', linux: 'Linux', win32: 'Windows' }

const prefixLength = (cidr: string | null) => {
  const bits = cidr?.split('/')[1]
  return bits ? `/${bits}` : undefined
}

type Row = { id: string; label: string; value: ReactNode }

function DetailPanel({
  title,
  description,
  rows,
  loading,
  footer,
  children
}: {
  title: string
  description: string
  rows?: Row[]
  loading: boolean
  footer?: ReactNode
  children?: ReactNode
}) {
  const headingId = useId()
  return (
    <Surface
      level='panel'
      role='region'
      aria-labelledby={headingId}
      className='grid min-w-0 content-start gap-3 p-3 sm:p-4'
    >
      <div className='grid gap-0.5'>
        <h3
          id={headingId}
          className='text-sm font-medium'
        >
          {title}
        </h3>
        <p className='text-xs/5 text-foreground-muted'>{description}</p>
      </div>
      {loading && (
        <div className='grid gap-2'>
          <Skeleton className='h-4 w-3/4' />
          <Skeleton className='h-4 w-2/3' />
          <Skeleton className='h-4 w-1/2' />
        </div>
      )}
      {!loading && rows && (
        <dl className='grid grid-cols-[minmax(0,max-content)_minmax(0,1fr)] gap-x-6 gap-y-2 text-sm'>
          {rows.map(row => (
            <div
              key={row.id}
              className='col-span-2 grid grid-cols-subgrid'
            >
              <dt className='text-foreground-muted'>{row.label}</dt>
              <dd className='min-w-0 wrap-anywhere tabular-nums'>{row.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {!loading && children}
      {footer}
    </Surface>
  )
}

function hostRows(stats: SystemStats, t: DetailsTranslator, formatters: Formatters): Row[] {
  const bootedAt = new Date(Date.now() - stats.uptimeSeconds * 1000)
  return [
    {
      id: 'rebroid',
      label: t('host.rebroid'),
      value: stats.rebroidVersion === 'dev' ? t('host.developmentBuild') : stats.rebroidVersion
    },
    { id: 'hostname', label: t('host.hostname'), value: stats.hostname },
    {
      id: 'system',
      label: t('host.system'),
      value: t('host.systemValue', {
        platform: platformNames[stats.platform] ?? stats.platform,
        release: stats.osRelease,
        architecture: stats.architecture
      })
    },
    {
      id: 'processor',
      label: t('host.processor'),
      value: t('host.processorValue', { cpu: stats.cpu, count: stats.cpuCores })
    },
    {
      id: 'memory',
      label: t('host.memory'),
      value: formatters.bytes(stats.totalMemoryBytes, { precision: 'compact' })
    },
    {
      id: 'runningSince',
      label: t('host.runningSince'),
      value: (
        <DateTimeValue
          value={bootedAt.toISOString()}
          compact
        />
      )
    },
    { id: 'timeZone', label: t('host.timeZone'), value: stats.timeZone },
    { id: 'node', label: t('host.node'), value: stats.nodeVersion }
  ]
}

function engineRows(resources: SystemResources, t: DetailsTranslator, formatters: Formatters): Row[] {
  const unknown = t('engine.notReported')
  return [
    {
      id: 'cpus',
      label: t('engine.cpus'),
      value: resources.hostCpuCores === null ? unknown : formatters.number(resources.hostCpuCores)
    },
    {
      id: 'memory',
      label: t('engine.memory'),
      value:
        resources.hostMemoryBytes === null
          ? unknown
          : formatters.bytes(resources.hostMemoryBytes, { precision: 'compact' })
    },
    {
      id: 'freeStorage',
      label: t('engine.freeStorage'),
      value:
        resources.dockerRootAvailableBytes === null
          ? unknown
          : formatters.bytes(resources.dockerRootAvailableBytes, { precision: 'compact' })
    },
    {
      id: 'lastStats',
      label: t('engine.lastStats'),
      value: resources.containerStatsCollectedAt ? (
        <DateTimeValue
          value={resources.containerStatsCollectedAt}
          compact
        />
      ) : (
        t('engine.noDeviceRunning')
      )
    }
  ]
}

/** Reference facts below the vitals: the host, the container engine, and how to reach the host. */
export function SystemDetails({
  stats,
  resources,
  statsLoading,
  resourcesLoading
}: {
  stats?: SystemStats
  resources?: SystemResources
  statsLoading: boolean
  resourcesLoading: boolean
}) {
  const t = useTranslations('platformSystem.details')
  const formatters = useFormatters()
  const showHost = statsLoading || stats
  const showEngine = resourcesLoading || resources
  if (!showHost && !showEngine) return null
  return (
    <section
      aria-label={t('label')}
      className={cn('grid min-w-0 gap-3', showEngine ? 'lg:grid-cols-3' : 'lg:grid-cols-2')}
    >
      {showHost && (
        <DetailPanel
          title={t('host.title')}
          description={t('host.description')}
          rows={stats ? hostRows(stats, t, formatters) : undefined}
          loading={statsLoading}
        />
      )}
      {showEngine && (
        <DetailPanel
          title={t('engine.title')}
          description={t('engine.description')}
          rows={resources ? engineRows(resources, t, formatters) : undefined}
          loading={resourcesLoading}
          footer={
            <ResourceLink
              href={pagePath('/admin/docker')}
              className='inline-flex items-center gap-1 justify-self-start text-sm'
            >
              {t('engine.dockerLink')}
              <IconArrowRight
                aria-hidden='true'
                className='size-4'
              />
            </ResourceLink>
          }
        />
      )}
      {showHost && (
        <DetailPanel
          title={t('network.title')}
          description={t('network.description')}
          loading={statsLoading}
        >
          {stats?.addresses.length ? (
            <ul className='grid gap-2'>
              {stats.addresses.map(item => (
                <li
                  key={item.name + item.address}
                  className='grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2'
                >
                  <span className='grid min-w-0'>
                    <span className='font-mono text-sm wrap-anywhere'>{item.address}</span>
                    <span className='text-xs text-foreground-muted'>
                      {[item.name, item.family, prefixLength(item.cidr)].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <CopyButton
                    value={item.address}
                    label={t('network.copy', { address: item.address })}
                    iconOnly
                  />
                </li>
              ))}
            </ul>
          ) : (
            <p className='text-sm text-foreground-muted'>{t('network.empty')}</p>
          )}
        </DetailPanel>
      )}
    </section>
  )
}
