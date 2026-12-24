'use client'

import { useState } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useVisibilityAwareInterval } from '@/hooks/use-visibility-aware-interval'
import { streamQualities, streamQualitySettings, type StreamQuality } from './stream-quality'
import type { StreamStatistics } from './stream-messages'

const readEveryMs = 1_000

/** How the picture is sent, and what the connection carries right now. */
export const StreamPicturePanel = ({
  quality,
  onQuality,
  read
}: {
  quality: StreamQuality
  onQuality: (quality: StreamQuality) => void
  read: () => StreamStatistics | null
}) => {
  const t = useTranslations('containerScreen.picture')
  const format = useFormatter()
  const [statistics, setStatistics] = useState<StreamStatistics | null>(null)
  useVisibilityAwareInterval({
    immediate: true,
    intervalMs: readEveryMs,
    runOnFocus: false,
    task: () => setStatistics(read())
  })
  const { bitrate, framerate } = streamQualitySettings[quality]
  const { fps, latencyMs, bandwidthMbps } = statistics ?? { fps: null, latencyMs: null, bandwidthMbps: null }
  const readings = [
    fps === null ? null : t('fps', { value: format.number(fps, { maximumFractionDigits: 0 }) }),
    latencyMs === null ? null : t('latency', { value: format.number(latencyMs, { maximumFractionDigits: 0 }) }),
    bandwidthMbps === null
      ? null
      : t('bandwidth', { value: format.number(bandwidthMbps, { maximumFractionDigits: bandwidthMbps < 10 ? 1 : 0 }) })
  ].filter(reading => reading !== null)

  return (
    <div className='grid gap-4'>
      <FormField
        layout='vertical'
        label={t('quality')}
        description={t('description', { framerate: String(framerate), bitrate: format.number(bitrate) })}
      >
        <SegmentedControl
          aria-label={t('quality')}
          value={quality}
          options={streamQualities.map(value => ({ value, label: t(`qualities.${value}`) }))}
          onValueChange={onQuality}
        />
      </FormField>
      <p
        data-slot='stream-statistics'
        className='border-t border-surface-border/60 pt-3 text-xs text-foreground-muted tabular-nums'
      >
        {readings.length > 0 ? readings.join(' · ') : t('noReading')}
      </p>
    </div>
  )
}
