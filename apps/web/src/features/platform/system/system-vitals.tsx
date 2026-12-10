'use client'

import { useId, type ReactNode } from 'react'
import { IconArrowRight, IconBox } from '@tabler/icons-react'
import { Skeleton } from '@/components/ui/skeleton'
import { Surface } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { SystemResources } from '@/shared/contracts/system-resources'
import type { SystemStats } from '@/shared/contracts/system-stats'

type Tone = 'normal' | 'warning'

const memoryWarningPercent = 90
const cpuWarningPercent = 90
const storageWarningBytes = 10 * 1024 ** 3

const platformNames: Record<string, string> = { darwin: 'macOS', linux: 'Linux', win32: 'Windows' }

function formatUptime(seconds: number) {
  const days = Math.floor(seconds / 86_400)
  if (days >= 2) return `up ${days} days`
  const hours = Math.floor(seconds / 3600)
  if (hours >= 1) return `up ${hours} h`
  return `up ${Math.max(1, Math.floor(seconds / 60))} min`
}

const byteUnits = ['B', 'KB', 'MB', 'GB', 'TB']

/** "18 GB", "6.4 GB": one decimal below 10, whole numbers above. */
export function formatBytes(bytes: number) {
  if (bytes <= 0) return '0 B'
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), byteUnits.length - 1)
  const value = bytes / 1024 ** index
  const rounded = value < 10 ? Math.round(value * 10) / 10 : Math.round(value)
  return `${rounded} ${byteUnits[index]}`
}

const percent = (value: number) => `${Math.round(value)}%`

/** One muted line instead of a grid of platform facts. */
export function HostSummary({ stats, loading }: { stats?: SystemStats; loading: boolean }) {
  if (loading) return <Skeleton className='h-5 w-80 max-w-full' />
  if (!stats) return null
  const parts = [
    stats.hostname,
    `${platformNames[stats.platform] ?? stats.platform} ${stats.architecture}`,
    `${stats.cpu}, ${stats.cpuCores} cores`,
    formatUptime(stats.uptimeSeconds)
  ]
  return <p className='text-sm text-foreground-muted wrap-anywhere'>{parts.join(' · ')}</p>
}

function VitalCard({
  label,
  status,
  value,
  detail,
  tone = 'normal',
  loading,
  body,
  className,
  children
}: {
  /** The card's graphic, so the loading card reserves its exact height. */
  body?: 'history' | 'bar'
  className?: string
  label: string
  status?: string
  value: ReactNode
  detail: ReactNode
  tone?: Tone
  loading: boolean
  children?: ReactNode
}) {
  const headingId = useId()
  const warning = tone === 'warning' && !loading
  return (
    <Surface
      level='panel'
      role='region'
      aria-labelledby={headingId}
      className={cn(
        'grid min-w-0 content-start gap-2 p-3 sm:p-4',
        warning && 'ring-1 ring-warning/50 ring-inset',
        className
      )}
    >
      <div className='flex items-baseline justify-between gap-2'>
        <h2
          id={headingId}
          className='text-sm font-medium text-foreground-muted'
        >
          {label}
        </h2>
        {status && !loading && (
          <span className={cn('text-xs', warning ? 'text-warning' : 'text-foreground-muted')}>{status}</span>
        )}
      </div>
      {loading ? (
        <>
          {/* Same line heights as the value, graphic and detail they stand in for. */}
          <Skeleton className='h-9 w-24 max-sm:h-8' />
          {body === 'history' ? <Skeleton className='h-12 w-full' /> : null}
          {body === 'bar' ? <Skeleton className='h-2 w-full rounded-full' /> : null}
          {/* Half-width cards on phones wrap their detail: two lines beside a bar, three without one. */}
          <div className={cn('grid content-start', body === 'bar' && 'max-sm:min-h-10', !body && 'max-sm:min-h-15')}>
            <Skeleton className='h-5 w-2/3' />
          </div>
        </>
      ) : (
        <>
          <div className='text-3xl/9 font-medium tabular-nums max-sm:text-2xl/8'>{value}</div>
          {children}
          <div className='text-xs/5 text-foreground-muted'>{detail}</div>
        </>
      )}
    </Surface>
  )
}

/** Host usage with the Rebroid containers' share drawn as the leading segment. */
function UsageBar({ used, containers, tone }: { used: number; containers?: number; tone: Tone }) {
  const share = Math.min(containers ?? 0, used)
  return (
    <div
      aria-hidden='true'
      className='flex h-2 overflow-hidden rounded-full bg-surface-band'
    >
      {share > 0 && (
        <span
          className='bg-primary'
          style={{ width: `${share}%` }}
        />
      )}
      <span
        className={tone === 'warning' ? 'bg-warning' : 'bg-foreground-muted/45'}
        style={{ width: `${Math.max(0, used - share)}%` }}
      />
    </div>
  )
}

/** CPU over the last 50 seconds on a fixed 0–100% scale. */
function CpuHistory({ history }: { history: [string, number][] }) {
  if (history.length < 2) return <div className='h-12' />
  const values = history.map(([, value]) => value)
  const step = 100 / (values.length - 1)
  const points = values.map((value, index) => `${index * step},${100 - Math.min(100, value)}`).join(' ')
  const peak = Math.max(...values)
  const label = `CPU over the last ${values.length} seconds: peak ${percent(peak)}, now ${percent(values.at(-1) ?? 0)}`
  return (
    <div className='grid grid-cols-[minmax(0,1fr)_auto] gap-x-2'>
      <svg
        role='img'
        aria-label={label}
        viewBox='0 0 100 100'
        preserveAspectRatio='none'
        className='h-12 w-full overflow-visible'
      >
        <line
          x1='0'
          y1='50'
          x2='100'
          y2='50'
          className='stroke-surface-border'
          strokeDasharray='2 3'
          vectorEffect='non-scaling-stroke'
        />
        <polygon
          points={`0,100 ${points} 100,100`}
          className='fill-primary/12'
        />
        <polyline
          points={points}
          fill='none'
          className='stroke-primary'
          strokeWidth='1.5'
          strokeLinejoin='round'
          vectorEffect='non-scaling-stroke'
        />
        <line
          x1='0'
          y1='100'
          x2='100'
          y2='100'
          className='stroke-surface-border'
          vectorEffect='non-scaling-stroke'
        />
      </svg>
      <div
        aria-hidden='true'
        className='flex flex-col justify-between text-[0.6875rem]/3 text-foreground-muted tabular-nums'
      >
        <span>100%</span>
        <span>0%</span>
      </div>
    </div>
  )
}

export function SystemVitals({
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
  const sampled = (resources?.containerStatsSampled ?? resources?.containersRunning ?? 0) > 0
  const cpuNow = stats?.cpuUsagePercent ?? 0
  const recent = stats?.cpuHistory.slice(-10).map(([, value]) => value) ?? []
  const cpuBusy =
    recent.length > 0 && recent.reduce((sum, value) => sum + value, 0) / recent.length >= cpuWarningPercent
  const usedBytes = stats ? stats.totalMemoryBytes - stats.availableMemoryBytes : 0
  const memoryPercent = stats?.totalMemoryBytes ? (usedBytes / stats.totalMemoryBytes) * 100 : 0
  const containerMemoryPercent =
    stats?.totalMemoryBytes && sampled && resources
      ? (resources.managedContainersMemoryUsageBytes / stats.totalMemoryBytes) * 100
      : undefined
  const memoryTone: Tone = memoryPercent >= memoryWarningPercent ? 'warning' : 'normal'
  const freeStorage = resources?.dockerRootAvailableBytes ?? null
  const storageTone: Tone = freeStorage !== null && freeStorage < storageWarningBytes ? 'warning' : 'normal'
  const containerCpu = sampled && resources ? percent(resources.managedContainersCpuUsagePercent) : null
  const containerMemory = sampled && resources ? formatBytes(resources.managedContainersMemoryUsageBytes) : null

  let storageStatus: string | undefined = freeStorage === null ? undefined : 'free'
  if (storageTone === 'warning') storageStatus = 'Low'
  let storageDetail = 'Free space on the disk that holds Docker images and device data.'
  if (storageTone === 'warning') storageDetail = 'Low on space. New devices and image downloads may fail.'
  else if (!resourcesLoading && freeStorage === null) storageDetail = 'Docker did not report its storage.'

  return (
    <div className='grid min-w-0 grid-cols-2 gap-3 lg:grid-cols-3'>
      <VitalCard
        className='col-span-2 lg:col-span-1'
        label='CPU'
        status={stats ? `load ${stats.loadAverage.toFixed(1)}` : undefined}
        value={stats?.cpuUsagePercent === null ? '—' : percent(cpuNow)}
        detail={
          <>
            Last 50 seconds{containerCpu ? ` · devices ${containerCpu}` : ''}
            {cpuBusy && <span className='text-warning'> · busy for the last 10 seconds</span>}
          </>
        }
        tone={cpuBusy ? 'warning' : 'normal'}
        loading={statsLoading}
        body='history'
      >
        <CpuHistory history={stats?.cpuHistory ?? []} />
      </VitalCard>
      <VitalCard
        label='Memory'
        status={memoryTone === 'warning' ? 'High' : undefined}
        value={percent(memoryPercent)}
        detail={
          <>
            {formatBytes(usedBytes)} of {formatBytes(stats?.totalMemoryBytes ?? 0)} in use
            {containerMemory ? ` · devices ${containerMemory}` : ''}
          </>
        }
        tone={memoryTone}
        loading={statsLoading}
        body='bar'
      >
        <UsageBar
          used={memoryPercent}
          containers={containerMemoryPercent}
          tone={memoryTone}
        />
      </VitalCard>
      <VitalCard
        label='Docker storage'
        status={storageStatus}
        value={freeStorage === null ? '—' : formatBytes(freeStorage)}
        detail={storageDetail}
        tone={storageTone}
        loading={resourcesLoading}
      />
    </div>
  )
}

export function ContainersSummary({ resources, loading }: { resources?: SystemResources; loading: boolean }) {
  const running = resources?.containersRunning ?? 0
  const sampled = resources?.containerStatsSampled ?? running
  let usage = 'No device is running, so there are no container stats.'
  if (running > 0 && sampled === 0) usage = 'Container stats were not collected this time.'
  else if (running > 0 && resources)
    usage = `Devices use ${percent(resources.managedContainersCpuUsagePercent)} CPU and ${formatBytes(resources.managedContainersMemoryUsageBytes)} memory${sampled < running ? ` (${sampled} of ${running} sampled)` : ''}.`
  return (
    <Surface
      level='panel'
      className='grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1 p-4 sm:grid-cols-[auto_minmax(0,1fr)_auto]'
    >
      <IconBox
        aria-hidden='true'
        className='size-5 text-foreground-muted'
      />
      {loading ? (
        <Skeleton className='h-5 w-64 max-w-full' />
      ) : (
        <div className='grid min-w-0 gap-0.5'>
          <h2 className='text-sm font-medium'>
            {resources?.containersTotal ?? 0} device containers · {running} running ·{' '}
            {resources?.containersStopped ?? 0} stopped
          </h2>
          <p className='text-xs/5 text-foreground-muted'>{usage}</p>
        </div>
      )}
      <ResourceLink
        href='/runtime/containers'
        className='col-start-2 inline-flex items-center gap-1 justify-self-start text-sm sm:col-start-3'
      >
        Containers
        <IconArrowRight
          aria-hidden='true'
          className='size-4'
        />
      </ResourceLink>
    </Surface>
  )
}
