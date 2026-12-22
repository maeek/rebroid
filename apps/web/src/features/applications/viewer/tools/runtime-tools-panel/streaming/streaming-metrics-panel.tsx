'use client'

import { useState, type ReactNode } from 'react'
import { useFormatter, useLocale, useTranslations } from 'next-intl'
import { Badge, type BadgeProps } from '@/components/ui/badge'
import { Disclosure, DisclosureSummary } from '@/components/ui/disclosure'
import { Notice } from '@/components/ui/notice'
import { cn } from '@/lib/utils'
import { streamHistoryWindowMs, type StreamHistoryPoint, type StreamStatus } from './stream-health'
import { StreamingGraphs } from './streaming-graphs'
import type { StreamHistoryReader } from './stream-history'
import type { ViewerStreamMetricsV4 } from '@rebroid/core/android/viewer-stream'

const metricFormats = new Map<string, Intl.NumberFormat>()

/** A diagnostic number with fixed decimals in the reader's notation, or "--" when the viewer did not report it. */
const formatMetric = (locale: string, value: number | undefined, digits = 0) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '--'
  const key = `${locale}:${digits}`
  let format = metricFormats.get(key)
  if (!format) {
    format = new Intl.NumberFormat(locale, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
      useGrouping: false
    })
    metricFormats.set(key, format)
  }
  return format.format(Number(value.toFixed(digits)))
}

/** `metricValue(value, digits)` in the active language. */
const useMetricValue = () => {
  const locale = useLocale()
  return (value: number | undefined, digits = 0) => formatMetric(locale, value, digits)
}

const transportNames: Record<ViewerStreamMetricsV4['transport'], string> = {
  webrtc: 'WebRTC',
  websocket: 'WebSocket'
}

const statusBadgeVariants: Record<StreamStatus, BadgeProps['variant']> = {
  live: 'success',
  idle: 'neutral',
  dropping: 'warning',
  stalled: 'danger',
  waiting: 'neutral',
  'no-data': 'neutral'
}

const StatusDescription = ({ status, quietFrameShown }: { status: StreamStatus; quietFrameShown: boolean }) => {
  const t = useTranslations('viewer.streaming.health')
  if (status === 'stalled') {
    return (
      <Notice
        tone='warning'
        title={t('stalledTitle')}
        description={t('stalledDescription')}
      />
    )
  }
  let text: string
  if (status === 'idle') text = quietFrameShown ? t('idleConfirmed') : t('idle')
  else if (status === 'dropping') text = t('dropping')
  else if (status === 'no-data') text = t('noData')
  else if (status === 'waiting') text = t('waiting')
  else text = t('live')
  return <p className='text-xs text-foreground-muted touch:text-sm/5'>{text}</p>
}

/** What this viewer gets instead of its own settings: another transport, or another viewer's stream. */
const ConnectionNotices = ({ metrics }: { metrics: ViewerStreamMetricsV4 }) => {
  const t = useTranslations('viewer.streaming.connection')
  const format = useFormatter()
  const { transportFallback, sharedProfile, effectiveProfile } = metrics
  return (
    <>
      {transportFallback ? (
        <Notice
          tone='info'
          title={t('fallbackTitle')}
          description={t(`fallback.${transportFallback}`)}
        />
      ) : null}
      {sharedProfile ? (
        <Notice
          tone='info'
          title={t('sharedTitle')}
          description={t(effectiveProfile.audio ? 'sharedWithSound' : 'sharedWithoutSound', {
            bitrate: format.number(effectiveProfile.bitrate / 1_000_000)
          })}
        />
      ) : null}
    </>
  )
}

const Stat = ({ label, value, unit, note }: { label: string; value: string; unit?: string; note?: string }) => (
  <div className='grid min-w-0 content-start gap-0.5'>
    <dt className='truncate text-xs text-foreground-muted'>{label}</dt>
    <dd className='flex min-w-0 items-baseline gap-1 tabular-nums'>
      <span className='text-lg font-medium text-foreground'>{value}</span>
      {unit ? <span className='text-xs text-foreground-muted'>{unit}</span> : null}
    </dd>
    {note ? <dd className='truncate text-xs text-foreground-muted tabular-nums'>{note}</dd> : null}
  </div>
)

const HeadlineStats = ({
  point,
  windowDrops,
  hovering,
  stale
}: {
  point: StreamHistoryPoint
  windowDrops: number
  hovering: boolean
  stale: boolean
}) => {
  const t = useTranslations('viewer.streaming.stats')
  const metricValue = useMetricValue()
  const format = useFormatter()
  const idle = point.health === 'idle'
  const websocket = point.transport === 'websocket'
  return (
    <dl className={cn('grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4', stale && !hovering && 'opacity-60')}>
      <Stat
        label={t('frameRate')}
        value={idle ? t('idle') : metricValue(point.presentedFps)}
        unit={idle ? undefined : 'fps'}
        note={idle ? t('noNewFrames') : t('sourceFps', { value: metricValue(point.sourceFps) })}
      />
      <Stat
        label={t('bitrate')}
        value={idle ? t('idle') : metricValue(point.bitrateMbps, 1)}
        unit={idle ? undefined : 'Mbps'}
        note={idle ? t('screenUnchanged') : t('onTheWire')}
      />
      <Stat
        label={t('dropped')}
        value={format.number(hovering ? point.droppedFrames : windowDrops, 'integer')}
        unit={t('frames', { count: hovering ? point.droppedFrames : windowDrops })}
        note={hovering ? t('inThisSecond') : t('lastFiveMinutes')}
      />
      <Stat
        label={websocket ? t('relayQueue') : t('roundTrip')}
        value={metricValue(point.latencyMs)}
        unit='ms'
        note={point.jitterMs === undefined ? undefined : t('jitter', { value: metricValue(point.jitterMs, 1) })}
      />
    </dl>
  )
}

const DiagnosticValue = ({ label, value }: { label: string; value: string }) => (
  <div className='flex min-w-0 items-center justify-between gap-3 border-b border-surface-border/50 py-1.5 last:border-b-0'>
    <span className='shrink-0 text-foreground-muted'>{label}</span>
    <span className='truncate font-mono text-foreground'>{value}</span>
  </div>
)

const DiagnosticGroup = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className='grid'>
    <h4 className='pt-2 pb-1 text-xs font-medium text-foreground'>{title}</h4>
    {children}
  </div>
)

const StreamingDiagnostics = ({ metrics }: { metrics: ViewerStreamMetricsV4 }) => {
  const t = useTranslations('viewer.streaming.details')
  const tAck = useTranslations('viewer.streaming.frameAcknowledgement')
  const metricValue = useMetricValue()
  const profile = metrics.effectiveProfile
  const sizeChange = metrics.displaySizePresentation
  const webrtc = metrics.transport === 'webrtc'
  let sizeChangeDetails: string | undefined
  if (sizeChange) {
    const previous = `${sizeChange.previous.width}×${sizeChange.previous.height}`
    const current = `${sizeChange.current.width}×${sizeChange.current.height}`
    const duration = sizeChange.elapsedMs === undefined ? '' : ` · ${metricValue(sizeChange.elapsedMs)} ms`
    sizeChangeDetails = `${previous} → ${current}${duration}`
  }
  return (
    <Disclosure className='rounded-control border border-surface-border/70 px-3 py-2 text-xs'>
      <DisclosureSummary className='cursor-pointer font-medium text-foreground'>{t('title')}</DisclosureSummary>
      <div className='mt-1 grid'>
        <DiagnosticGroup title={t('pipeline')}>
          <DiagnosticValue
            label={t('fpsByStage')}
            value={[
              metrics.sourceFps,
              metrics.bridgeInputFps ?? metrics.relayIngressFps,
              metrics.rtpSentFps,
              metrics.receivedFps,
              metrics.decodedFps,
              metrics.presentedFps
            ]
              .map(value => metricValue(value))
              .join(' → ')}
          />
          <DiagnosticValue
            label={t('frameGap')}
            value={`${metricValue(metrics.frameGapP95Ms, 1)} / ${metricValue(metrics.frameGapMaxMs, 1)} ms`}
          />
          <DiagnosticValue
            label={t('decodeQueue')}
            value={t('framesValue', {
              value: `${metricValue(metrics.decoderQueueDepth)} / ${metricValue(metrics.presentationSequenceLag)}`
            })}
          />
          <DiagnosticValue
            label={t('liveEdgeBuffer')}
            value={t('bufferValue', {
              value: metricValue(metrics.mseBufferedLeadMs ?? metrics.webrtcJitterBufferDepthMs, 1),
              target: metricValue(metrics.jitterBufferTargetMs)
            })}
          />
          <DiagnosticValue
            label={t('relayWrite')}
            value={`${metricValue(metrics.relayP95Ms, 2)} / ${metricValue(metrics.rtpWriteP95Ms, 2)} ms`}
          />
          <DiagnosticValue
            label={t('droppedTotal')}
            value={t('droppedValue', {
              relay: metricValue(metrics.relayDroppedFrames),
              decode: metricValue(metrics.decodeDroppedFrames),
              present: metricValue(metrics.presentationDroppedFrames)
            })}
          />
          {webrtc && (
            <>
              <DiagnosticValue
                label={t('receivedDecodedPresented')}
                value={[metrics.receivedFrames, metrics.decodedFrames, metrics.presentedFrames]
                  .map(value => metricValue(value))
                  .join(' / ')}
              />
              <DiagnosticValue
                label={t('packets')}
                value={[metrics.receiverPacketsLost, metrics.receiverNackCount, metrics.receiverPliCount]
                  .map(value => metricValue(value))
                  .join(' / ')}
              />
            </>
          )}
        </DiagnosticGroup>
        <DiagnosticGroup title={t('video')}>
          <DiagnosticValue
            label={t('renderer')}
            value={`${metrics.renderer}${metrics.decoderPreference ? ` / ${metrics.decoderPreference}` : ''}`}
          />
          <DiagnosticValue
            label={t('encoder')}
            value={profile.actualEncoder ?? t('unknown')}
          />
          <DiagnosticValue
            label={t('h264Profile')}
            value={metrics.negotiatedH264ProfileLevelId ?? metrics.h264ProfileLevelId ?? t('unknown')}
          />
          <DiagnosticValue
            label={t('dimensions')}
            value={metrics.width && metrics.height ? `${metrics.width}×${metrics.height}` : t('unknown')}
          />
          {sizeChangeDetails && (
            <DiagnosticValue
              label={t('firstFrameAtNewSize')}
              value={sizeChangeDetails}
            />
          )}
        </DiagnosticGroup>
        <DiagnosticGroup title={t('session')}>
          {webrtc && metrics.frameAcknowledgement && (
            <DiagnosticValue
              label={t('frameAcknowledgement')}
              value={[
                tAck(metrics.frameAcknowledgement),
                metrics.frameAcknowledgementsSent === undefined
                  ? undefined
                  : t('acknowledgementsSent', { value: metricValue(metrics.frameAcknowledgementsSent) })
              ]
                .filter(Boolean)
                .join(' · ')}
            />
          )}
          {webrtc && (
            <>
              <DiagnosticValue
                label={t('consumerAttempt')}
                value={metrics.consumerAttemptId ?? t('unknown')}
              />
              <DiagnosticValue
                label={t('sourceAttempt')}
                value={metrics.sourceAttemptId ?? t('unknown')}
              />
              <DiagnosticValue
                label={t('codecGeneration')}
                value={`${metricValue(metrics.sourceCodecGeneration)} / ${metricValue(metrics.videoResetGeneration)}`}
              />
              <DiagnosticValue
                label={t('resetCompletion')}
                value={
                  metrics.videoResetCompletedGeneration === undefined
                    ? t('resetPending')
                    : t('resetCompleted', {
                        generation: metricValue(metrics.videoResetCompletedGeneration),
                        elapsed: metricValue(metrics.videoResetElapsedMs)
                      })
                }
              />
            </>
          )}
          <DiagnosticValue
            label={t('recovery')}
            value={t('recoveryValue', {
              reconnect: metricValue(metrics.reconnectCount),
              resync: metricValue(metrics.resyncCount),
              reset: metricValue(metrics.videoResetCount)
            })}
          />
        </DiagnosticGroup>
      </div>
    </Disclosure>
  )
}

const IntervalLegend = () => {
  const t = useTranslations('viewer.streaming.legend')
  return (
    <div className='flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-foreground-muted'>
      <span className='flex items-center gap-1.5'>
        <span
          aria-hidden='true'
          className='inline-block size-3 rounded-[3px] border border-surface-border text-foreground-muted'
          style={{
            backgroundImage: 'repeating-linear-gradient(135deg, currentColor 0 1px, transparent 1px 4px)'
          }}
        />
        {t('idle')}
      </span>
      <span className='flex items-center gap-1.5'>
        <span
          aria-hidden='true'
          className='inline-block size-3 rounded-[3px] bg-danger/25'
        />
        {t('stalled')}
      </span>
    </div>
  )
}

/**
 * Live stream health for one display: a status, a few headline numbers, rolling graphs kept only in
 * this browser, and the raw counters under Details for debugging.
 */
export const StreamingMetricsPanel = ({
  metrics,
  history,
  stale,
  displaySelector,
  sampleTime
}: {
  metrics?: ViewerStreamMetricsV4
  history?: StreamHistoryReader
  /** The newest sample is older than the stale threshold. */
  stale: boolean
  displaySelector?: ReactNode
  sampleTime?: ReactNode
}) => {
  const t = useTranslations('viewer.streaming')
  const format = useFormatter()
  const [hoverAt, setHoverAt] = useState<number | null>(null)
  const points = history?.toArray() ?? []
  const latest = points.at(-1)
  const hovered = hoverAt === null ? undefined : points.find(point => point.at === hoverAt)
  let status: StreamStatus = 'waiting'
  if (latest) status = stale ? 'no-data' : latest.health
  const windowStart = (latest?.at ?? 0) - streamHistoryWindowMs
  const windowDrops = points.reduce((sum, point) => (point.at > windowStart ? sum + point.droppedFrames : sum), 0)
  const shown = hovered ?? latest

  return (
    <section
      aria-labelledby='stream-health-heading'
      className='grid gap-4'
    >
      <div className='grid gap-2'>
        <div className='flex items-center justify-between gap-3'>
          <h3
            id='stream-health-heading'
            className='text-sm font-medium text-foreground'
          >
            {t('health.title')}
          </h3>
          <div className='flex items-center gap-1.5'>
            {metrics ? <Badge variant='neutral'>{transportNames[metrics.transport]}</Badge> : null}
            <Badge
              variant={statusBadgeVariants[status]}
              aria-live='polite'
            >
              {t(`status.${status}`)}
            </Badge>
          </div>
        </div>
        {displaySelector}
      </div>
      {metrics ? <ConnectionNotices metrics={metrics} /> : null}
      {metrics ? (
        <StatusDescription
          status={status}
          quietFrameShown={metrics.frameAcknowledgement === 'sent'}
        />
      ) : (
        <p className='text-xs text-foreground-muted'>{t('health.waiting')}</p>
      )}
      {shown ? (
        <div className='grid gap-1'>
          {hovered ? (
            <p className='text-xs text-foreground-muted tabular-nums'>
              {t('sampleAt', { time: format.dateTime(hovered.at, { timeStyle: 'medium' }) })}
            </p>
          ) : (
            sampleTime
          )}
          <HeadlineStats
            point={shown}
            windowDrops={windowDrops}
            hovering={hovered !== undefined}
            stale={stale}
          />
        </div>
      ) : null}
      {history && latest ? (
        <div className='grid gap-3'>
          <StreamingGraphs
            history={history}
            latestAt={latest.at}
            transport={latest.transport}
            hoverAt={hovered?.at ?? null}
            onHoverChange={setHoverAt}
          />
          <IntervalLegend />
        </div>
      ) : null}
      {metrics ? <StreamingDiagnostics metrics={metrics} /> : null}
    </section>
  )
}
