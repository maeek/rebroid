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
import { LiveResourceChart } from '@/shared/ui/platform/live-resources/live-resource-chart'
import { LiveResourceCard } from '@/shared/ui/platform/live-resources/live-resources-section'
import {
  liveStatsHistoryLimit,
  liveStatsSampleIntervalMs
} from '@/shared/ui/platform/live-resources/live-stats-history'
import { PlatformResourceSection } from '@/shared/ui/platform/platform-resource-section'
import { appendHostResourceSample, emptyHostResourceHistory, type HostResourceHistory } from './host-resources-model'
import type { VirtualMachineHost, VirtualMachineHostResources } from '@/shared/contracts/virtual-machines'

const sampleSeconds = liveStatsSampleIntervalMs / 1000

/** Live CPU and memory of a connected host, from libvirt's node statistics, in the style of a container's graphs. */
export const HostResourcesSection = ({ host }: { host: VirtualMachineHost }) => {
  const t = useTranslations('virtualMachines.hosts.resources')
  const intl = useFormatter()
  const format = useFormatters()
  const failureText = useFailureText()
  const [paused, setPaused] = useState(false)
  const [history, setHistory] = useState<HostResourceHistory>(emptyHostResourceHistory)
  const [recorded, setRecorded] = useState<VirtualMachineHostResources | undefined>()
  const connected = host.state.state === 'connected'
  const { data: resources, error } = usePollingQuery<VirtualMachineHostResources>(
    connected ? ['virtual-machines', 'host-resources', host.id] : null,
    ({ signal }) => getBff(`/api/bff/virtual-machines/hosts/${encodeURIComponent(host.id)}/resources`, signal),
    { enabled: !paused, intervalMs: liveStatsSampleIntervalMs }
  )

  // Record each new sample once. The history is page state only and resets when the page closes.
  if (resources && resources !== recorded) {
    setRecorded(resources)
    setHistory(current => appendHostResourceSample(current, resources, liveStatsHistoryLimit))
  }

  const percent = (value: number) =>
    intl.number(value / 100, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 })
  const { points } = history
  const latest = points.at(-1)
  const cpuCount = history.last?.cpuCount
  const peakCpu = points.reduce((peak, point) => Math.max(peak, point.cpuPercent), 0)
  const peakMemory = points.reduce((peak, point) => Math.max(peak, point.memoryBytes), 0)
  const memoryTotal = latest?.memoryTotalBytes
  const loading = connected && !latest && !error
  const failure = connected && error ? failureText.message(error, t('failed')) : null

  return (
    <PlatformResourceSection
      surface='plain'
      title={t('title')}
      headingSpacing='compact'
      description={
        connected ? (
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
        connected ? (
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
      <Visible when={!connected}>
        <Notice
          tone='info'
          title={t('notConnected')}
        />
      </Visible>
      <Visible when={failure}>
        <Notice
          tone='danger'
          title={failure}
        />
      </Visible>
      <Visible when={connected}>
        <div className='grid min-w-0 gap-3 md:grid-cols-2'>
          <LiveResourceCard
            label={t('cpu')}
            loading={loading}
            value={latest ? percent(latest.cpuPercent) : '—'}
            detail={t('cpuDetail', { cpus: cpuCount ?? 0, peak: percent(peakCpu) })}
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
                ? t('memoryDetail', { peak: format.bytes(peakMemory), total: format.bytes(memoryTotal) })
                : null
            }
            chart={
              <LiveResourceChart
                slots={liveStatsHistoryLimit}
                max={memoryTotal}
                series={[{ values: points.map(point => point.memoryBytes), className: 'text-chart-2' }]}
              />
            }
          />
        </div>
        <p className='text-xs text-foreground-muted'>{t('sampling', { seconds: sampleSeconds })}</p>
      </Visible>
    </PlatformResourceSection>
  )
}
