'use client'

import { useMemo } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { FormField } from '@/components/ui/form-field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { getViewerPlayerCapabilities } from '@/features/applications/viewer/player/viewer-player-capabilities'
import {
  viewerPlayerDefinitions,
  viewerStreamingPresets
} from '@/features/applications/viewer/settings/viewer-settings'
import { ViewerBitrateField } from '@/features/applications/viewer/tools/runtime-tools-panel/streaming/viewer-bitrate-field'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { ToolSection } from '../tool-section'
import type { ViewerSettings } from '@/features/applications/viewer/settings/viewer-settings'

export const StreamingToolsSection = ({
  viewerSettings,
  onViewerSettingsChange,
  bitrateInput,
  onBitrateInputChange,
  className,
  hideHeader,
  audioSupported = true
}: {
  viewerSettings: ViewerSettings
  onViewerSettingsChange: (patch: Partial<ViewerSettings>) => void
  bitrateInput: string
  onBitrateInputChange: (value: string) => void
  className?: string
  audioSupported?: boolean
  hideHeader?: boolean
}) => {
  const t = useTranslations('viewer.streaming.settings')
  const tPlayers = useTranslations('viewer.streaming.players')
  const format = useFormatter()
  const { isFeatureEnabled } = useFeatureFlags()
  const webrtcEnabled = isFeatureEnabled('feature.display-webrtc')
  const transport = webrtcEnabled ? viewerSettings.transport : 'websocket'
  const playerCapabilities = useMemo(() => getViewerPlayerCapabilities(), [])
  const selectedPlayer = viewerPlayerDefinitions.find(player => player.value === viewerSettings.player)
  const selectedCapability = playerCapabilities[viewerSettings.player]
  const selectedPreset = viewerStreamingPresets[viewerSettings.preset]
  const presetIsCustom =
    selectedPreset.player !== viewerSettings.player ||
    selectedPreset.transport !== viewerSettings.transport ||
    selectedPreset.bitrateMbps !== viewerSettings.bitrateMbps ||
    selectedPreset.maxFps !== viewerSettings.maxFps ||
    selectedPreset.maxSize !== viewerSettings.maxSize

  const rendererNote = selectedCapability.reason
    ? tPlayers(`unavailable.${selectedCapability.reason}`)
    : selectedPlayer && tPlayers(`${selectedPlayer.value}.description`)
  const streamingSummary = [
    selectedPlayer ? tPlayers(`${selectedPlayer.value}.label`) : viewerSettings.player,
    t('bitrateValue', { value: format.number(viewerSettings.bitrateMbps) }),
    t('fpsValue', { value: viewerSettings.maxFps }),
    viewerSettings.maxSize === 0 ? t('nativeResolution') : t('longEdge', { value: viewerSettings.maxSize })
  ].join(' • ')

  return (
    <ToolSection
      title={
        <div className='flex items-center gap-x-2'>
          {t('title')}
          <Badge
            variant={transport === 'webrtc' ? 'success' : 'neutral'}
            className='uppercase tracking-wide px-1.5 py-0.5 text-xs font-medium'
          >
            {transport === 'webrtc' ? 'WebRTC' : 'WebSocket'}
          </Badge>
        </div>
      }
      description={
        <div className='flex flex-wrap items-center gap-x-1 text-xs text-foreground-muted'>
          <span>{streamingSummary}</span>
          <span>{'•'}</span>
          <span>{rendererNote}</span>
        </div>
      }
      className={className}
      hideHeader={hideHeader}
    >
      <div className='flex flex-col gap-4'>
        <FormField
          layout='vertical'
          label={t('transport')}
        >
          <Select
            value={transport}
            disabled={!webrtcEnabled}
            onValueChange={value =>
              onViewerSettingsChange({ transport: value === 'websocket' ? 'websocket' : 'webrtc' })
            }
          >
            <SelectTrigger className='w-full'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {webrtcEnabled ? <SelectItem value='webrtc'>{'WebRTC'}</SelectItem> : null}
              <SelectItem value='websocket'>{'WebSocket'}</SelectItem>
            </SelectContent>
          </Select>
        </FormField>

        {audioSupported && (
          <FormField
            label={t('sound')}
            description={viewerSettings.soundEnabled ? t('soundOn') : t('soundOff')}
            layout='horizontal'
          >
            <Switch
              className='relative touch:after:absolute touch:after:-inset-x-1 touch:after:-inset-y-3'
              checked={viewerSettings.soundEnabled}
              onCheckedChange={enabled => onViewerSettingsChange({ soundEnabled: Boolean(enabled) })}
              aria-label={t('soundLabel')}
            />
          </FormField>
        )}

        <FormField
          layout='vertical'
          label={t('preset')}
        >
          <Select
            value={presetIsCustom ? 'custom' : viewerSettings.preset}
            onValueChange={value => {
              if (value !== 'custom') onViewerSettingsChange(viewerStreamingPresets[value])
            }}
          >
            <SelectTrigger className='w-full'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem
                value='custom'
                disabled
              >
                {t('presets.custom')}
              </SelectItem>
              <SelectItem value='low-latency'>{t('presets.low-latency')}</SelectItem>
              <SelectItem value='balanced'>{t('presets.balanced')}</SelectItem>
              <SelectItem value='high-quality'>{t('presets.high-quality')}</SelectItem>
              <SelectItem value='bandwidth-saver'>{t('presets.bandwidth-saver')}</SelectItem>
            </SelectContent>
          </Select>
        </FormField>

        <ViewerBitrateField
          value={bitrateInput}
          onValueChange={onBitrateInputChange}
        />

        <p className='text-xs text-foreground-muted touch:text-sm/5'>
          {t('encoderNote', { value: format.number(viewerSettings.bitrateMbps) })}
        </p>
      </div>
    </ToolSection>
  )
}
