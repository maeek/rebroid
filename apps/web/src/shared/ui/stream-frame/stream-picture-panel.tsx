'use client'

import { useFormatter, useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { ChoiceList } from '@/shared/ui/console-player/choice-list'
import { ConnectionReadings } from '@/shared/ui/console-player/connection-readings'
import { PanelSection } from '@/shared/ui/console-player/console-panel'
import { streamQualities, streamQualitySettings, type StreamQuality } from './stream-quality'
import { StreamSizeField } from './stream-size-field'
import type { StreamStatistics } from './stream-messages'
import type { StreamSize } from './stream-size'

/** What the connection carries, how the picture is sent, how large the screen is, and how loud it plays. */
export const StreamPicturePanel = ({
  quality,
  onQuality,
  size,
  onSize,
  sound,
  onSound,
  volume,
  onVolume,
  read
}: {
  quality: StreamQuality
  onQuality: (quality: StreamQuality) => void
  /** Null for an account that only watches: the size is one for everybody at the screen. */
  size: StreamSize | null
  onSize: (size: StreamSize) => void
  sound: boolean
  onSound: (on: boolean) => void
  /** In percent. */
  volume: number
  onVolume: (volume: number) => void
  read: () => StreamStatistics | null
}) => {
  const t = useTranslations('containerScreen.picture')
  const tToolbar = useTranslations('containerScreen.toolbar')
  const format = useFormatter()

  return (
    <div className='grid gap-6'>
      <PanelSection title={t('connection')}>
        <ConnectionReadings
          read={() => {
            const { fps = null, latencyMs = null, bandwidthMbps = null } = read() ?? {}
            return [
              { id: 'fps', label: t('fps'), unit: t('fpsUnit'), value: fps },
              { id: 'latency', label: t('latency'), unit: t('latencyUnit'), value: latencyMs },
              {
                id: 'bandwidth',
                label: t('bandwidth'),
                unit: t('bandwidthUnit'),
                value: bandwidthMbps,
                digits: bandwidthMbps !== null && bandwidthMbps >= 10 ? 0 : 1
              }
            ]
          }}
        />
      </PanelSection>
      <PanelSection title={t('quality')}>
        <ChoiceList
          label={t('quality')}
          value={quality}
          options={streamQualities.map(value => ({
            value,
            label: t(`qualities.${value}`),
            description: t(`description.${value}`, {
              framerate: String(streamQualitySettings[value].framerate),
              bitrate: format.number(streamQualitySettings[value].bitrate)
            })
          }))}
          onValueChange={onQuality}
        />
      </PanelSection>
      {size ? (
        <StreamSizeField
          value={size}
          onChange={onSize}
        />
      ) : null}
      <PanelSection title={tToolbar('sound')}>
        <div className='grid gap-3'>
          <FormField
            layout='horizontal'
            label={t('playSound')}
          >
            <Switch
              checked={sound}
              onCheckedChange={on => onSound(on)}
              aria-label={t('playSound')}
            />
          </FormField>
          <FormField
            layout='vertical'
            label={tToolbar('volume')}
          >
            <Slider
              aria-label={tToolbar('volume')}
              min={0}
              max={100}
              step={5}
              value={[volume]}
              disabled={!sound}
              onValueChange={([next]) => onVolume(next)}
            />
          </FormField>
        </div>
      </PanelSection>
    </div>
  )
}
