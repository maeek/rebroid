'use client'

import { useMemo } from 'react'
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

  const rendererNote = selectedCapability.reason ?? selectedPlayer?.description
  const streamingSummary = `${selectedPlayer?.label ?? viewerSettings.player} • ${viewerSettings.bitrateMbps} Mbps • ${viewerSettings.maxFps} fps • ${viewerSettings.maxSize === 0 ? 'Native resolution' : `${viewerSettings.maxSize}px long edge`}`

  return (
    <ToolSection
      title={
        <div className='flex items-center gap-x-2'>
          Streaming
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
          <span>•</span>
          <span>{rendererNote}</span>
        </div>
      }
      className={className}
      hideHeader={hideHeader}
    >
      <div className='flex flex-col gap-4'>
        <FormField
          layout='vertical'
          label='Transport'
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
              {webrtcEnabled ? <SelectItem value='webrtc'>WebRTC</SelectItem> : null}
              <SelectItem value='websocket'>WebSocket</SelectItem>
            </SelectContent>
          </Select>
        </FormField>

        {audioSupported && (
          <FormField
            label='Sound capture'
            description={viewerSettings.soundEnabled ? 'Request Android audio for this stream.' : 'Video-only stream.'}
            layout='horizontal'
          >
            <Switch
              className='relative touch:after:absolute touch:after:-inset-x-1 touch:after:-inset-y-3'
              checked={viewerSettings.soundEnabled}
              onCheckedChange={enabled => onViewerSettingsChange({ soundEnabled: Boolean(enabled) })}
              aria-label='Enable Android sound capture'
            />
          </FormField>
        )}

        <FormField
          layout='vertical'
          label='Preset'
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
                Custom
              </SelectItem>
              <SelectItem value='low-latency'>Low latency</SelectItem>
              <SelectItem value='balanced'>Balanced</SelectItem>
              <SelectItem value='high-quality'>High quality</SelectItem>
              <SelectItem value='bandwidth-saver'>Bandwidth saver</SelectItem>
            </SelectContent>
          </Select>
        </FormField>

        <ViewerBitrateField
          value={bitrateInput}
          onValueChange={onBitrateInputChange}
        />

        <p className='text-xs text-foreground-muted touch:text-sm/5'>
          Encoder target {viewerSettings.bitrateMbps} Mbps is an upper quality target. Wire bitrate reflects current
          encoded traffic and is naturally lower on static screens. Interactive streaming always requests native
          resolution at 60 fps.
        </p>
      </div>
    </ToolSection>
  )
}
