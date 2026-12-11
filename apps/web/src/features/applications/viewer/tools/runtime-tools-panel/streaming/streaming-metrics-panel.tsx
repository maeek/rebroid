'use client'

import { useState, type ReactNode } from 'react'
import { Badge, type BadgeProps } from '@/components/ui/badge'
import { Disclosure, DisclosureSummary } from '@/components/ui/disclosure'
import { Notice } from '@/components/ui/notice'
import { frameAcknowledgementLabels } from '@/features/applications/viewer/display/display-viewer-stream-status'
import { cn } from '@/lib/utils'
import { streamHistoryWindowMs, type StreamHistoryPoint, type StreamStatus } from './stream-health'
import { StreamingGraphs } from './streaming-graphs'
import type { StreamHistoryReader } from './stream-history'
import type { ViewerStreamMetricsV4 } from '@rebroid/android-application-core/viewer-stream'

const metricValue = (value: number | undefined, digits = 0) =>
  typeof value === 'number' && Number.isFinite(value) ? value.toFixed(digits) : '--'

const statusBadges: Record<StreamStatus, { label: string; variant: BadgeProps['variant'] }> = {
  live: { label: 'Live', variant: 'success' },
  idle: { label: 'Idle', variant: 'neutral' },
  dropping: { label: 'Dropping frames', variant: 'warning' },
  stalled: { label: 'Stalled', variant: 'danger' },
  waiting: { label: 'Waiting', variant: 'neutral' },
  'no-data': { label: 'No recent samples', variant: 'neutral' }
}

const StatusDescription = ({ status, quietFrameShown }: { status: StreamStatus; quietFrameShown: boolean }) => {
  if (status === 'stalled') {
    return (
      <Notice
        tone='warning'
        title='Video stalled'
        description='The device is producing frames that are not reaching the screen. The viewer resyncs or reconnects on its own.'
      />
    )
  }
  let text: string
  if (status === 'idle') {
    text = `The screen hasn't changed. The encoder only sends frames when the picture changes, so frame rate and bitrate rest at zero.${quietFrameShown ? ' The last frame was confirmed on screen.' : ''}`
  } else if (status === 'dropping') {
    text =
      'Frames were dropped in the last second. Occasional drops are normal; steady drops point to network or decoder load.'
  } else if (status === 'no-data') {
    text =
      'The viewer has not reported for a few seconds. The page may be in the background, or the stream may have closed.'
  } else if (status === 'waiting') {
    text = 'Collecting the first sample for this display…'
  } else {
    text = 'New frames are reaching the screen.'
  }
  return <p className='text-xs text-foreground-muted touch:text-sm/5'>{text}</p>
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
  const idle = point.health === 'idle'
  const websocket = point.transport === 'websocket'
  return (
    <dl className={cn('grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4', stale && !hovering && 'opacity-60')}>
      <Stat
        label='Frame rate'
        value={idle ? 'Idle' : metricValue(point.presentedFps)}
        unit={idle ? undefined : 'fps'}
        note={idle ? 'No new frames' : `Source ${metricValue(point.sourceFps)} fps`}
      />
      <Stat
        label='Bitrate'
        value={idle ? 'Idle' : metricValue(point.bitrateMbps, 1)}
        unit={idle ? undefined : 'Mbps'}
        note={idle ? 'Screen unchanged' : 'On the wire'}
      />
      <Stat
        label='Dropped'
        value={String(hovering ? point.droppedFrames : windowDrops)}
        unit='frames'
        note={hovering ? 'In this second' : 'Last 5 minutes'}
      />
      <Stat
        label={websocket ? 'Relay queue' : 'Round trip'}
        value={metricValue(point.latencyMs)}
        unit='ms'
        note={point.jitterMs === undefined ? undefined : `Jitter ${metricValue(point.jitterMs, 1)} ms`}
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
      <DisclosureSummary className='cursor-pointer font-medium text-foreground'>Details</DisclosureSummary>
      <div className='mt-1 grid'>
        <DiagnosticGroup title='Pipeline'>
          <DiagnosticValue
            label='FPS by stage'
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
            label='Frame gap p95 / max'
            value={`${metricValue(metrics.frameGapP95Ms, 1)} / ${metricValue(metrics.frameGapMaxMs, 1)} ms`}
          />
          <DiagnosticValue
            label='Decode / presentation queue'
            value={`${metricValue(metrics.decoderQueueDepth)} / ${metricValue(metrics.presentationSequenceLag)} frames`}
          />
          <DiagnosticValue
            label='Live-edge buffer'
            value={`${metricValue(
              metrics.mseBufferedLeadMs ?? metrics.webrtcJitterBufferDepthMs,
              1
            )} ms (target ${metricValue(metrics.jitterBufferTargetMs)} ms)`}
          />
          <DiagnosticValue
            label='Relay / RTP write p95'
            value={`${metricValue(metrics.relayP95Ms, 2)} / ${metricValue(metrics.rtpWriteP95Ms, 2)} ms`}
          />
          <DiagnosticValue
            label='Dropped (total)'
            value={`${metricValue(metrics.relayDroppedFrames)} relay, ${metricValue(
              metrics.decodeDroppedFrames
            )} decode, ${metricValue(metrics.presentationDroppedFrames)} present`}
          />
          {webrtc && (
            <>
              <DiagnosticValue
                label='Received / decoded / presented'
                value={[metrics.receivedFrames, metrics.decodedFrames, metrics.presentedFrames]
                  .map(value => metricValue(value))
                  .join(' / ')}
              />
              <DiagnosticValue
                label='Packets lost / NACK / PLI'
                value={[metrics.receiverPacketsLost, metrics.receiverNackCount, metrics.receiverPliCount]
                  .map(value => metricValue(value))
                  .join(' / ')}
              />
            </>
          )}
        </DiagnosticGroup>
        <DiagnosticGroup title='Video'>
          <DiagnosticValue
            label='Renderer'
            value={`${metrics.renderer}${metrics.decoderPreference ? ` / ${metrics.decoderPreference}` : ''}`}
          />
          <DiagnosticValue
            label='Encoder'
            value={profile.actualEncoder ?? 'unknown'}
          />
          <DiagnosticValue
            label='H.264 profile'
            value={metrics.negotiatedH264ProfileLevelId ?? metrics.h264ProfileLevelId ?? 'unknown'}
          />
          <DiagnosticValue
            label='Dimensions'
            value={metrics.width && metrics.height ? `${metrics.width}×${metrics.height}` : 'unknown'}
          />
          {sizeChangeDetails && (
            <DiagnosticValue
              label='First frame at new size'
              value={sizeChangeDetails}
            />
          )}
        </DiagnosticGroup>
        <DiagnosticGroup title='Session'>
          {webrtc && metrics.frameAcknowledgement && (
            <DiagnosticValue
              label='Frame acknowledgement'
              value={[
                frameAcknowledgementLabels[metrics.frameAcknowledgement],
                metrics.frameAcknowledgementsSent === undefined
                  ? undefined
                  : `${metricValue(metrics.frameAcknowledgementsSent)} sent this attempt`
              ]
                .filter(Boolean)
                .join(' · ')}
            />
          )}
          {webrtc && (
            <>
              <DiagnosticValue
                label='Consumer attempt'
                value={metrics.consumerAttemptId ?? 'unknown'}
              />
              <DiagnosticValue
                label='Source attempt'
                value={metrics.sourceAttemptId ?? 'unknown'}
              />
              <DiagnosticValue
                label='Codec / reset generation'
                value={`${metricValue(metrics.sourceCodecGeneration)} / ${metricValue(metrics.videoResetGeneration)}`}
              />
              <DiagnosticValue
                label='Encoder reset completion'
                value={
                  metrics.videoResetCompletedGeneration === undefined
                    ? 'pending or not requested'
                    : [
                        `generation ${metricValue(metrics.videoResetCompletedGeneration)}`,
                        `in ${metricValue(metrics.videoResetElapsedMs)} ms`
                      ].join(' ')
                }
              />
            </>
          )}
          <DiagnosticValue
            label='Recovery'
            value={[
              `${metricValue(metrics.reconnectCount)} reconnect`,
              `${metricValue(metrics.resyncCount)} resync`,
              `${metricValue(metrics.videoResetCount)} reset`
            ].join(', ')}
          />
        </DiagnosticGroup>
      </div>
    </Disclosure>
  )
}

const IntervalLegend = () => (
  <div className='flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-foreground-muted'>
    <span className='flex items-center gap-1.5'>
      <span
        aria-hidden='true'
        className='inline-block size-3 rounded-[3px] border border-surface-border text-foreground-muted'
        style={{
          backgroundImage: 'repeating-linear-gradient(135deg, currentColor 0 1px, transparent 1px 4px)'
        }}
      />
      Idle: screen unchanged
    </span>
    <span className='flex items-center gap-1.5'>
      <span
        aria-hidden='true'
        className='inline-block size-3 rounded-[3px] bg-danger/25'
      />
      Stalled
    </span>
  </div>
)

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
  const [hoverAt, setHoverAt] = useState<number | null>(null)
  const points = history?.toArray() ?? []
  const latest = points.at(-1)
  const hovered = hoverAt === null ? undefined : points.find(point => point.at === hoverAt)
  let status: StreamStatus = 'waiting'
  if (latest) status = stale ? 'no-data' : latest.health
  const badge = statusBadges[status]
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
            Stream health
          </h3>
          <Badge
            variant={badge.variant}
            aria-live='polite'
          >
            {badge.label}
          </Badge>
        </div>
        {displaySelector}
      </div>
      {metrics ? (
        <StatusDescription
          status={status}
          quietFrameShown={metrics.frameAcknowledgement === 'sent'}
        />
      ) : (
        <p className='text-xs text-foreground-muted'>Collecting the first sample for this display…</p>
      )}
      {shown ? (
        <div className='grid gap-1'>
          {hovered ? (
            <p className='text-xs text-foreground-muted tabular-nums'>At {new Date(hovered.at).toLocaleTimeString()}</p>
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
