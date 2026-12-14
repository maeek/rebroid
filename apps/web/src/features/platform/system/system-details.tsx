'use client'

import { useId, type ReactNode } from 'react'
import { IconArrowRight } from '@tabler/icons-react'
import { CopyButton } from '@/components/ui/copy-button'
import { Skeleton } from '@/components/ui/skeleton'
import { Surface } from '@/components/ui/surface'
import { formatBytes } from '@/lib/format-bytes'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { SystemResources } from '@/shared/contracts/system-resources'
import type { SystemStats } from '@/shared/contracts/system-stats'

const platformNames: Record<string, string> = { darwin: 'macOS', linux: 'Linux', win32: 'Windows' }

const prefixLength = (cidr: string | null) => {
  const bits = cidr?.split('/')[1]
  return bits ? `/${bits}` : undefined
}

type Row = { label: string; value: ReactNode }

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
              key={row.label}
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

const rebroidVersionLabel = (version: string) => (version === 'dev' ? 'Development build' : version)

function hostRows(stats: SystemStats): Row[] {
  const bootedAt = new Date(Date.now() - stats.uptimeSeconds * 1000)
  return [
    { label: 'Rebroid', value: rebroidVersionLabel(stats.rebroidVersion) },
    { label: 'Hostname', value: stats.hostname },
    {
      label: 'System',
      value: `${platformNames[stats.platform] ?? stats.platform} · kernel ${stats.osRelease} · ${stats.architecture}`
    },
    { label: 'Processor', value: `${stats.cpu} · ${stats.cpuCores} cores` },
    { label: 'Memory', value: formatBytes(stats.totalMemoryBytes, { precision: 'compact' }) },
    {
      label: 'Running since',
      value: (
        <DateTimeValue
          value={bootedAt.toISOString()}
          compact
        />
      )
    },
    { label: 'Time zone', value: stats.timeZone },
    { label: 'Node.js', value: stats.nodeVersion }
  ]
}

function engineRows(resources: SystemResources): Row[] {
  const unknown = 'Not reported'
  return [
    { label: 'CPUs', value: resources.hostCpuCores ?? unknown },
    {
      label: 'Memory',
      value:
        resources.hostMemoryBytes === null ? unknown : formatBytes(resources.hostMemoryBytes, { precision: 'compact' })
    },
    {
      label: 'Free storage',
      value:
        resources.dockerRootAvailableBytes === null
          ? unknown
          : formatBytes(resources.dockerRootAvailableBytes, { precision: 'compact' })
    },
    {
      label: 'Last stats',
      value: resources.containerStatsCollectedAt ? (
        <DateTimeValue
          value={resources.containerStatsCollectedAt}
          compact
        />
      ) : (
        'No device running'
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
  const showHost = statsLoading || stats
  const showEngine = resourcesLoading || resources
  if (!showHost && !showEngine) return null
  return (
    <section
      aria-label='System details'
      className='grid min-w-0 gap-3 lg:grid-cols-3'
    >
      {showHost && (
        <DetailPanel
          title='This host'
          description='The machine running the Rebroid web service.'
          rows={stats ? hostRows(stats) : undefined}
          loading={statsLoading}
        />
      )}
      {showEngine && (
        <DetailPanel
          title='Container engine'
          description='What Docker can give devices. On a Mac this is the engine’s virtual machine, not the whole host.'
          rows={resources ? engineRows(resources) : undefined}
          loading={resourcesLoading}
          footer={
            <ResourceLink
              href='/runtime/docker'
              className='inline-flex items-center gap-1 justify-self-start text-sm'
            >
              Docker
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
          title='Network addresses'
          description='Addresses other machines on your network can use to reach this host.'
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
                    label={`Copy ${item.address}`}
                    iconOnly
                  />
                </li>
              ))}
            </ul>
          ) : (
            <p className='text-sm text-foreground-muted'>No external network address found.</p>
          )}
        </DetailPanel>
      )}
    </section>
  )
}
