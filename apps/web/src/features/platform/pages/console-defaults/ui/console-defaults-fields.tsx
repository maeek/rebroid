'use client'

import { Button } from '@/components/ui/button'
import { NumericUnitInput } from '@/components/ui/numeric-unit-input'
import { SegmentedControl, SegmentedControlPlaceholder } from '@/components/ui/segmented-control'
import { Skeleton } from '@/components/ui/skeleton'
import { StatusBadge } from '@/components/ui/status-badge'
import { Switch } from '@/components/ui/switch'
import {
  viewerStreamingPresetBitrates,
  type ViewerStreamingPreset
} from '@/shared/model/settings/viewer-streaming-preset'
import { SettingsField, SettingsItem, SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import type { GeneralUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'

const presetOptions = [
  { value: 'low-latency', label: 'Low latency' },
  { value: 'balanced', label: 'Balanced' },
  { value: 'high-quality', label: 'High quality' },
  { value: 'bandwidth-saver', label: 'Bandwidth saver' }
] as const satisfies readonly { value: ViewerStreamingPreset; label: string }[]

const fixedStreamFacts = ['Native resolution', '60 fps', 'Keyframe every second'] as const

const presetBitrate = (preset: ViewerStreamingPreset) => viewerStreamingPresetBitrates[preset]

const roundToHalf = (value: number) => Math.round(value * 2) / 2

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

export const ConsoleDefaultsFields = ({
  settings,
  onSettingsChange,
  onRestore,
  loading = false
}: {
  settings: GeneralUiSettings
  onSettingsChange: (patch: Partial<GeneralUiSettings>) => void
  onRestore?: () => void
  loading?: boolean
}) => {
  const recommendedBitrate = presetBitrate(settings.defaultViewerPreset)
  const customBitrate = settings.defaultViewerBitrateMbps !== recommendedBitrate
  return (
    <SettingsSections>
      <SettingsSection
        title='Stream quality'
        description='Starting quality for new viewer sessions. Users can change it in their viewer.'
      >
        <SettingsField
          label='Preset'
          field='defaultViewerPreset'
          description='Choosing a preset also sets its bitrate.'
        >
          {loading ? (
            <SegmentedControlPlaceholder
              options={presetOptions}
              className='max-sm:grid max-sm:w-full max-sm:grid-cols-2'
            />
          ) : (
            <SegmentedControl
              aria-label='Preset'
              className='max-sm:grid max-sm:w-full max-sm:grid-cols-2'
              value={settings.defaultViewerPreset}
              options={presetOptions}
              onValueChange={defaultViewerPreset =>
                onSettingsChange({
                  defaultViewerPreset,
                  defaultViewerBitrateMbps: presetBitrate(defaultViewerPreset)
                })
              }
            />
          )}
        </SettingsField>
        <SettingsField
          label='Bitrate'
          field='defaultViewerBitrateMbps'
          description={
            customBitrate
              ? `Custom. The preset uses ${recommendedBitrate} Mbps.`
              : 'Set by the preset. Change it to use a custom bitrate.'
          }
          labelAction={
            customBitrate && !loading ? (
              <Button
                type='button'
                variant='link'
                size='sm'
                className='h-auto p-0 text-xs'
                onClick={() => onSettingsChange({ defaultViewerBitrateMbps: recommendedBitrate })}
              >
                Use preset bitrate
              </Button>
            ) : undefined
          }
        >
          {loading ? (
            <Skeleton className='touch-control h-9 w-28' />
          ) : (
            <NumericUnitInput
              className='w-28'
              type='number'
              unit='Mbps'
              min={1}
              max={32}
              step={0.5}
              value={settings.defaultViewerBitrateMbps}
              onChange={event => {
                const bitrate = event.target.valueAsNumber
                if (Number.isFinite(bitrate)) onSettingsChange({ defaultViewerBitrateMbps: bitrate })
              }}
              onBlur={() =>
                onSettingsChange({
                  defaultViewerBitrateMbps: clamp(roundToHalf(settings.defaultViewerBitrateMbps), 1, 32)
                })
              }
            />
          )}
        </SettingsField>
        <SettingsItem
          description={
            <span className='flex flex-wrap items-center gap-2'>
              <span>Always</span>
              {fixedStreamFacts.map(fact => (
                <StatusBadge key={fact}>{fact}</StatusBadge>
              ))}
            </span>
          }
        />
      </SettingsSection>

      <SettingsSection
        title='Viewer starts with'
        description='Per-session defaults. Users can switch these in the viewer.'
      >
        <SettingsField
          label='Keyboard captured in fullscreen'
          field='defaultViewerKeyboardCaptureEnabled'
          description='Shortcuts go to the device instead of the browser while in fullscreen.'
        >
          {loading ? (
            <Skeleton className='h-5 w-9 rounded-full' />
          ) : (
            <Switch
              checked={settings.defaultViewerKeyboardCaptureEnabled}
              onCheckedChange={checked => onSettingsChange({ defaultViewerKeyboardCaptureEnabled: checked })}
            />
          )}
        </SettingsField>
        <SettingsField
          label='Sound on'
          field='defaultViewerSoundEnabled'
          description='Requested only when the stream supports audio.'
        >
          {loading ? (
            <Skeleton className='h-5 w-9 rounded-full' />
          ) : (
            <Switch
              checked={settings.defaultViewerSoundEnabled}
              onCheckedChange={checked => onSettingsChange({ defaultViewerSoundEnabled: checked })}
            />
          )}
        </SettingsField>
      </SettingsSection>

      <SettingsSection
        title='Lists'
        description='How the console keeps device and run lists current.'
      >
        <SettingsField
          label='List refresh interval'
          field='appListRefreshIntervalSeconds'
          description='Shorter intervals add load on the orchestrator.'
        >
          {loading ? (
            <Skeleton className='touch-control h-9 w-28' />
          ) : (
            <NumericUnitInput
              className='w-28'
              type='number'
              unit='seconds'
              min={2}
              max={120}
              value={settings.appListRefreshIntervalSeconds}
              onChange={event => {
                const seconds = event.target.valueAsNumber
                if (Number.isFinite(seconds)) onSettingsChange({ appListRefreshIntervalSeconds: seconds })
              }}
              onBlur={() =>
                onSettingsChange({
                  appListRefreshIntervalSeconds: clamp(Math.round(settings.appListRefreshIntervalSeconds), 2, 120)
                })
              }
            />
          )}
        </SettingsField>
      </SettingsSection>

      <SettingsSection
        title='Reset'
        description='Return every value on this page to its built-in default.'
      >
        <SettingsItem
          title='Restore console defaults'
          description='Discards unsaved edits and immediately restores these settings for everyone.'
        >
          <Button
            type='button'
            variant='ghost'
            size='sm'
            disabled={loading || !onRestore}
            onClick={onRestore}
          >
            Restore defaults…
          </Button>
        </SettingsItem>
      </SettingsSection>
    </SettingsSections>
  )
}
