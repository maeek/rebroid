'use client'

import type { ComponentProps, ReactNode } from 'react'
import { IconAdjustmentsHorizontal, IconList, IconPlayerPlay, IconRestore } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { NumberInput } from '@/components/ui/number-input'
import { SegmentedControl, SegmentedControlPlaceholder } from '@/components/ui/segmented-control'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { useFormatters } from '@/lib/use-formatters'
import {
  viewerStreamingPresetBitrates,
  type ViewerStreamingPreset
} from '@/shared/model/settings/viewer-streaming-preset'
import { SettingsField, SettingsItem, SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import type { GeneralUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'

const presets = [
  'low-latency',
  'balanced',
  'high-quality',
  'bandwidth-saver'
] as const satisfies readonly ViewerStreamingPreset[]

const fixedStreamFacts = ['nativeResolution', 'frameRate', 'keyframeInterval'] as const

const presetBitrate = (preset: ViewerStreamingPreset) => viewerStreamingPresetBitrates[preset]

const roundToHalf = (value: number) => Math.round(value * 2) / 2

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** Keeps the field's injected id and descriptions on the input while the preset action sits beside it. */
const BitrateInput = ({ presetAction, ...props }: ComponentProps<typeof NumberInput> & { presetAction: ReactNode }) => (
  <div className='flex items-center gap-3'>
    {presetAction}
    <NumberInput {...props} />
  </div>
)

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
  const t = useTranslations('platformPages.consoleDefaults.fields')
  const format = useFormatters()
  const presetOptions = presets.map(value => ({ value, label: t(`presets.${value}`) }))
  const recommendedBitrate = presetBitrate(settings.defaultViewerPreset)
  const customBitrate = settings.defaultViewerBitrateMbps !== recommendedBitrate
  return (
    <SettingsSections>
      <SettingsSection
        icon={<IconAdjustmentsHorizontal />}
        title={t('streamQuality.title')}
        description={t('streamQuality.description')}
      >
        <SettingsField
          label={t('preset.label')}
          field='defaultViewerPreset'
          description={t('preset.description')}
        >
          {loading ? (
            <SegmentedControlPlaceholder
              options={presetOptions}
              className='max-sm:grid max-sm:w-full max-sm:grid-cols-2'
            />
          ) : (
            <SegmentedControl
              aria-label={t('preset.label')}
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
          label={t('bitrate.label')}
          field='defaultViewerBitrateMbps'
          description={
            customBitrate
              ? t('bitrate.custom', { bitrate: format.number(recommendedBitrate) })
              : t('bitrate.fromPreset')
          }
        >
          {loading ? (
            <Skeleton className='touch-control h-9 w-44' />
          ) : (
            <BitrateInput
              unit={t('bitrate.unit')}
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
              presetAction={
                customBitrate ? (
                  <Button
                    type='button'
                    variant='link'
                    size='sm'
                    className='h-auto p-0 text-xs'
                    onClick={() => onSettingsChange({ defaultViewerBitrateMbps: recommendedBitrate })}
                  >
                    {t('bitrate.usePreset')}
                  </Button>
                ) : null
              }
            />
          )}
        </SettingsField>
        <SettingsItem
          description={
            <span className='flex flex-wrap items-center gap-2'>
              <span>{t('streamQuality.always')}</span>
              {fixedStreamFacts.map(fact => (
                <Badge key={fact}>{t(`streamQuality.facts.${fact}`)}</Badge>
              ))}
            </span>
          }
        />
      </SettingsSection>

      <SettingsSection
        icon={<IconPlayerPlay />}
        title={t('viewerStart.title')}
        description={t('viewerStart.description')}
      >
        <SettingsField
          label={t('viewerStart.keyboardCapture.label')}
          field='defaultViewerKeyboardCaptureEnabled'
          description={t('viewerStart.keyboardCapture.description')}
        >
          {loading ? (
            <Skeleton className='h-6 w-10 rounded-full' />
          ) : (
            <Switch
              checked={settings.defaultViewerKeyboardCaptureEnabled}
              onCheckedChange={checked => onSettingsChange({ defaultViewerKeyboardCaptureEnabled: checked })}
            />
          )}
        </SettingsField>
        <SettingsField
          label={t('viewerStart.sound.label')}
          field='defaultViewerSoundEnabled'
          description={t('viewerStart.sound.description')}
        >
          {loading ? (
            <Skeleton className='h-6 w-10 rounded-full' />
          ) : (
            <Switch
              checked={settings.defaultViewerSoundEnabled}
              onCheckedChange={checked => onSettingsChange({ defaultViewerSoundEnabled: checked })}
            />
          )}
        </SettingsField>
      </SettingsSection>

      <SettingsSection
        icon={<IconList />}
        title={t('lists.title')}
        description={t('lists.description')}
      >
        <SettingsField
          label={t('lists.refreshInterval.label')}
          field='appListRefreshIntervalSeconds'
          description={t('lists.refreshInterval.description')}
        >
          {loading ? (
            <Skeleton className='touch-control h-9 w-44' />
          ) : (
            <NumberInput
              unit={t('lists.refreshInterval.unit')}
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
        icon={<IconRestore />}
        title={t('reset.title')}
        description={t('reset.description')}
      >
        <SettingsItem
          title={t('reset.restoreTitle')}
          description={t('reset.restoreDescription')}
        >
          <Button
            type='button'
            variant='ghost'
            size='sm'
            disabled={loading || !onRestore}
            onClick={onRestore}
          >
            {t('reset.restoreAction')}
          </Button>
        </SettingsItem>
      </SettingsSection>
    </SettingsSections>
  )
}
