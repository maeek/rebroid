'use client'

import { useState } from 'react'
import { IconPlayerPauseFilled, IconPlayerPlayFilled, IconTrash } from '@tabler/icons-react'
import { useFormatter, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { StatusDot } from '@/components/ui/status-dot'
import { Visible } from '@/components/ui/visible'
import { useFailureText } from '@/hooks/use-failure-text'
import { usePollingQuery } from '@/hooks/use-polling-query'
import { getBff } from '@/lib/http/bff'
import { useFormatters } from '@/lib/use-formatters'
import { isVirtualMachineRunning } from '@/shared/model/machines/virtual-machine-power-actions'
import { LiveResourceChart } from '@/shared/ui/platform/live-resources/live-resource-chart'
import { LiveResourceCard } from '@/shared/ui/platform/live-resources/live-resources-section'
import {
  liveStatsHistoryLimit,
  liveStatsSampleIntervalMs
} from '@/shared/ui/platform/live-resources/live-stats-history'
import { PlatformResourceSection } from '@/shared/ui/platform/platform-resource-section'
import {
  appendMachinePerformanceSample,
  emptyMachinePerformanceHistory,
  summarizeMachinePerformance,
  type MachinePerformanceHistory
} from './machine-performance-history'
import type { VirtualMachineStatsRead, VirtualMachineSummary } from '@/shared/contracts/virtual-machines'

type MachineState = VirtualMachineSummary['state']

const emptyReason = ({
  running,
  hostUnavailable,
  noStats
}: {
  running: boolean
  hostUnavailable: boolean
  noStats: boolean
}) => {
  if (!running) return 'stopped'
  if (hostUnavailable) return 'unreachable'
  return noStats ? 'noStats' : null
}

const sampleSeconds = liveStatsSampleIntervalMs / 1000

/** Live CPU, memory, disk and network of a running machine, from libvirt's domain statistics. */
export const MachinePerformanceSection = ({
  hostId,
  uuid,
  state
}: {
  hostId: string
  uuid: string
  state: MachineState
}) => {
  const t = useTranslations('virtualMachines.machine.performance')
  const intl = useFormatter()
  const format = useFormatters()
  const failureText = useFailureText()
  const [paused, setPaused] = useState(false)
  const [history, setHistory] = useState<MachinePerformanceHistory>(emptyMachinePerformanceHistory)
  const [recorded, setRecorded] = useState<VirtualMachineStatsRead['stats']>(null)
  const running = isVirtualMachineRunning(state)
  const { data, error } = usePollingQuery<VirtualMachineStatsRead>(
    running ? ['virtual-machines', 'machine-stats', hostId, uuid] : null,
    ({ signal }) =>
      getBff(
        `/api/bff/virtual-machines/machines/${encodeURIComponent(hostId)}/${encodeURIComponent(uuid)}/stats`,
        signal
      ),
    { enabled: !paused, intervalMs: liveStatsSampleIntervalMs }
  )
  const stats = data?.stats ?? null

  // Record each new sample once. The history is page state only and resets when the page closes.
  if (stats && stats !== recorded) {
    setRecorded(stats)
    setHistory(current => appendMachinePerformanceSample(current, stats, liveStatsHistoryLimit))
  }

  const percent = (value: number) =>
    intl.number(value / 100, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 })
  const rateText = (value: number) => `${format.bytes(Math.round(value))}/s`
  const { points } = history
  const latest = points.at(-1)
  const summary = summarizeMachinePerformance(points)
  const vcpus = history.last?.vcpus ?? null
  const memoryTotal = latest?.memoryTotalBytes ?? null
  const hostUnavailable = data !== undefined && data.host.state !== 'connected'
  const emptyKey = emptyReason({ running, hostUnavailable, noStats: data !== undefined && !stats })
  const loading = running && !latest && !error && !emptyKey
  const failure = running && error ? failureText.message(error, t('failed')) : null
  const showCharts = running && !emptyKey

  return (
    <PlatformResourceSection
      surface='plain'
      title={t('title')}
      headingSpacing='compact'
      description={
        showCharts ? (
          <span className='inline-flex items-center gap-2'>
            <StatusDot
              tone={paused ? 'neutral' : 'success'}
              pulse={!paused}
            />
            {paused ? t('paused') : t('live', { seconds: sampleSeconds })}
          </span>
        ) : undefined
      }
      actions={
        showCharts ? (
          <>
            <Button
              type='button'
              variant='secondary'
              size='sm'
              aria-pressed={paused}
              onClick={() => setPaused(value => !value)}
            >
              {paused ? (
                <IconPlayerPlayFilled
                  aria-hidden
                  className='size-4'
                />
              ) : (
                <IconPlayerPauseFilled
                  aria-hidden
                  className='size-4'
                />
              )}
              {paused ? t('resume') : t('pause')}
            </Button>
            <Button
              type='button'
              variant='ghost'
              size='sm'
              disabled={points.length === 0}
              onClick={() => setHistory(current => ({ points: [], last: current.last }))}
            >
              <IconTrash
                aria-hidden
                className='size-4'
              />
              {t('clear')}
            </Button>
          </>
        ) : undefined
      }
      contentClassName='gap-3'
    >
      <Visible when={emptyKey}>
        <Notice
          tone='info'
          title={emptyKey ? t(`empty.${emptyKey}`) : null}
        />
      </Visible>
      <Visible when={failure}>
        <Notice
          tone='danger'
          title={failure}
        />
      </Visible>
      <Visible when={showCharts}>
        <div className='grid min-w-0 gap-3 md:grid-cols-2'>
          <LiveResourceCard
            label={t('cpu')}
            loading={loading}
            value={latest ? percent(latest.cpuPercent) : '—'}
            detail={t('cpuDetail', { cpus: vcpus ?? 0, peak: percent(summary.cpuPeak) })}
            chart={
              <LiveResourceChart
                slots={liveStatsHistoryLimit}
                max={100}
                series={[{ values: points.map(point => point.cpuPercent), className: 'text-primary' }]}
              />
            }
          />
          <LiveResourceCard
            label={t('memory')}
            loading={loading}
            value={latest ? format.bytes(latest.memoryBytes) : '—'}
            detail={
              memoryTotal
                ? t('memoryDetail', { peak: format.bytes(summary.memoryPeak), total: format.bytes(memoryTotal) })
                : t('memoryDetailNoTotal', { peak: format.bytes(summary.memoryPeak) })
            }
            chart={
              <LiveResourceChart
                slots={liveStatsHistoryLimit}
                max={memoryTotal ?? undefined}
                series={[{ values: points.map(point => point.memoryBytes), className: 'text-chart-2' }]}
              />
            }
          />
          <LiveResourceCard
            label={t('disk')}
            loading={loading}
            value={
              latest
                ? t('pair', {
                    first: rateText(latest.diskReadBytesPerSecond),
                    second: rateText(latest.diskWriteBytesPerSecond)
                  })
                : '—'
            }
            detail={t('diskDetail', {
              read: rateText(summary.diskReadPeak),
              write: rateText(summary.diskWritePeak)
            })}
            chart={
              <LiveResourceChart
                slots={liveStatsHistoryLimit}
                series={[
                  { values: points.map(point => point.diskReadBytesPerSecond), className: 'text-primary' },
                  { values: points.map(point => point.diskWriteBytesPerSecond), className: 'text-chart-2' }
                ]}
              />
            }
          />
          <LiveResourceCard
            label={t('network')}
            loading={loading}
            value={
              latest
                ? t('pair', {
                    first: rateText(latest.networkReceivedBytesPerSecond),
                    second: rateText(latest.networkSentBytesPerSecond)
                  })
                : '—'
            }
            detail={t('networkDetail', {
              received: rateText(summary.networkReceivedPeak),
              sent: rateText(summary.networkSentPeak)
            })}
            chart={
              <LiveResourceChart
                slots={liveStatsHistoryLimit}
                series={[
                  { values: points.map(point => point.networkReceivedBytesPerSecond), className: 'text-primary' },
                  { values: points.map(point => point.networkSentBytesPerSecond), className: 'text-chart-2' }
                ]}
              />
            }
          />
        </div>
        <p className='text-xs text-foreground-muted'>{t('sampling', { seconds: sampleSeconds })}</p>
      </Visible>
    </PlatformResourceSection>
  )
}
