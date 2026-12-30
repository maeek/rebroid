'use client'

import { useId, type ReactNode } from 'react'
import { IconArrowRight, IconBox } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Skeleton } from '@/components/ui/skeleton'
import { Surface } from '@/components/ui/surface'
import { useFormatters } from '@/lib/use-formatters'
import { cn } from '@/lib/utils'
import { pagePath } from '@/shared/navigation/path'
import { metricColors } from '@/shared/ui/metric-colors'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { SystemResources } from '@/shared/contracts/system-resources'
import type { SystemStats } from '@/shared/contracts/system-stats'

type Tone = 'normal' | 'warning'

const memoryWarningPercent = 90
const cpuWarningPercent = 90
const storageWarningBytes = 10 * 1024 ** 3

const platformNames: Record<string, string> = { darwin: 'macOS', linux: 'Linux', win32: 'Windows' }

type VitalsTranslator = ReturnType<typeof useTranslations<'platformSystem.vitals'>>

function formatHostUptime(seconds: number, t: VitalsTranslator) {
  const days = Math.floor(seconds / 86_400)
  if (days >= 2) return t('uptimeDays', { count: days })
  const hours = Math.floor(seconds / 3600)
  if (hours >= 1) return t('uptimeHours', { count: hours })
  return t('uptimeMinutes', { count: Math.max(1, Math.floor(seconds / 60)) })
}

/** "18 GB", "6.4 GB": one decimal below 10, whole numbers above, in the active language. */
const useVitalsFormat = () => {
  const t = useTranslations('platformSystem.vitals')
  const formatters = useFormatters()
  return {
    t,
    compactBytes: (bytes: number) => formatters.bytes(bytes, { precision: 'compact' }),
    percent: (value: number) => t('percent', { value: Math.round(value) })
  }
}

/** One muted line instead of a grid of platform facts. */
export function HostSummary({ stats, loading }: { stats?: SystemStats; loading: boolean }) {
  const t = useTranslations('platformSystem.vitals')
  if (loading) return <Skeleton className='h-5 w-80 max-w-full' />
  if (!stats) return null
  const parts = [
    stats.hostname,
    `${platformNames[stats.platform] ?? stats.platform} ${stats.architecture}`,
    t('processor', { cpu: stats.cpu, count: stats.cpuCores }),
    formatHostUptime(stats.uptimeSeconds, t)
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

/** Host memory with the Rebroid containers' share drawn as the leading segment. */
function MemoryBar({ used, containers, tone }: { used: number; containers?: number; tone: Tone }) {
  const share = Math.min(containers ?? 0, used)
  return (
    <div
      aria-hidden='true'
      className='flex h-2 overflow-hidden rounded-full bg-surface-band'
    >
      {share > 0 && (
        <span
          className={cn('bg-current', metricColors.memory)}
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
  const { t, percent } = useVitalsFormat()
  if (history.length < 2) return <div className='h-12' />
  const values = history.map(([, value]) => value)
  const step = 100 / (values.length - 1)
  const points = values.map((value, index) => `${index * step},${100 - Math.min(100, value)}`).join(' ')
  const peak = Math.max(...values)
  const label = t('cpuHistoryLabel', {
    count: values.length,
    peak: percent(peak),
    now: percent(values.at(-1) ?? 0)
  })
  return (
    <div className='grid grid-cols-[minmax(0,1fr)_auto] gap-x-2'>
      <svg
        role='img'
        aria-label={label}
        viewBox='0 0 100 100'
        preserveAspectRatio='none'
        className={cn('h-12 w-full overflow-visible', metricColors.cpu)}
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
          className='fill-current opacity-12'
        />
        <polyline
          points={points}
          fill='none'
          className='stroke-current'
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
        className='flex flex-col justify-between text-2xs/3 text-foreground-muted tabular-nums'
      >
        <span>{percent(100)}</span>
        <span>{percent(0)}</span>
      </div>
    </div>
  )
}

export function SystemVitals({
  stats,
  resources,
  showStorage = true,
  statsLoading,
  resourcesLoading
}: {
  stats?: SystemStats
  resources?: SystemResources
  /** The storage is the container engine's, so it goes when the engine does. */
  showStorage?: boolean
  statsLoading: boolean
  resourcesLoading: boolean
}) {
  const { t, compactBytes, percent } = useVitalsFormat()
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
  const containerMemory = sampled && resources ? compactBytes(resources.managedContainersMemoryUsageBytes) : null

  let storageStatus: string | undefined = freeStorage === null ? undefined : t('storage.free')
  if (storageTone === 'warning') storageStatus = t('storage.low')
  let storageDetail = t('storage.detail')
  if (storageTone === 'warning') storageDetail = t('storage.lowDetail')
  else if (!resourcesLoading && freeStorage === null) storageDetail = t('storage.notReported')

  return (
    <div className={cn('grid min-w-0 grid-cols-2 gap-3', showStorage && 'lg:grid-cols-3')}>
      <VitalCard
        className='col-span-2 lg:col-span-1'
        label={t('cpu.label')}
        status={stats ? t('cpu.load', { load: stats.loadAverage }) : undefined}
        value={stats?.cpuUsagePercent === null ? '—' : percent(cpuNow)}
        detail={
          <>
            {containerCpu ? t('cpu.detailWithDevices', { devices: containerCpu }) : t('cpu.detail')}
            {cpuBusy && <span className='text-warning'>{` · ${t('cpu.busy')}`}</span>}
          </>
        }
        tone={cpuBusy ? 'warning' : 'normal'}
        loading={statsLoading}
        body='history'
      >
        <CpuHistory history={stats?.cpuHistory ?? []} />
      </VitalCard>
      <VitalCard
        className={showStorage ? undefined : 'col-span-2 lg:col-span-1'}
        label={t('memory.label')}
        status={memoryTone === 'warning' ? t('memory.high') : undefined}
        value={percent(memoryPercent)}
        detail={
          <>
            {t('memory.inUse', { used: compactBytes(usedBytes), total: compactBytes(stats?.totalMemoryBytes ?? 0) })}
            {containerMemory ? ` · ${t('memory.devices', { devices: containerMemory })}` : ''}
          </>
        }
        tone={memoryTone}
        loading={statsLoading}
        body='bar'
      >
        <MemoryBar
          used={memoryPercent}
          containers={containerMemoryPercent}
          tone={memoryTone}
        />
      </VitalCard>
      {showStorage && (
        <VitalCard
          label={t('storage.label')}
          status={storageStatus}
          value={freeStorage === null ? '—' : compactBytes(freeStorage)}
          detail={storageDetail}
          tone={storageTone}
          loading={resourcesLoading}
        />
      )}
    </div>
  )
}

export function ContainersSummary({ resources, loading }: { resources?: SystemResources; loading: boolean }) {
  const { compactBytes, percent } = useVitalsFormat()
  const t = useTranslations('platformSystem.containers')
  const running = resources?.containersRunning ?? 0
  const sampled = resources?.containerStatsSampled ?? running
  let usage = t('noneRunning')
  if (running > 0 && sampled === 0) usage = t('notCollected')
  else if (running > 0 && resources) {
    const values = {
      cpu: percent(resources.managedContainersCpuUsagePercent),
      memory: compactBytes(resources.managedContainersMemoryUsageBytes)
    }
    usage = sampled < running ? t('usagePartial', { ...values, sampled, running }) : t('usage', values)
  }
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
            {t('summary', {
              total: resources?.containersTotal ?? 0,
              running,
              stopped: resources?.containersStopped ?? 0
            })}
          </h2>
          <p className='text-xs/5 text-foreground-muted'>{usage}</p>
        </div>
      )}
      <ResourceLink
        href={pagePath('/admin/docker/containers')}
        className='col-start-2 inline-flex items-center gap-1 justify-self-start text-sm sm:col-start-3'
      >
        {t('link')}
        <IconArrowRight
          aria-hidden='true'
          className='size-4'
        />
      </ResourceLink>
    </Surface>
  )
}
