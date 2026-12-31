'use client'

import { useTranslations } from 'next-intl'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { keepRunningSeconds, minutesFromSeconds } from '@/shared/model/settings/idle-timeout'
import { SettingsField, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { graphicsOptions, softwareRendering } from './graphics-options'
import { androidVersionOf, idleTimeouts, type SetupSettingsDraft } from './settings-draft'
import type { SetupSettingsFacts } from '@/shared/contracts/first-setup'

const minutesPerHour = 60

const useIdleText = () => {
  const t = useTranslations('auth.setupSettings.android')
  return (seconds: number) => {
    if (seconds === keepRunningSeconds) return t('idleNever')
    const minutes = minutesFromSeconds(seconds)
    return minutes % minutesPerHour === 0
      ? t('idleHours', { count: minutes / minutesPerHour })
      : t('idleMinutes', { count: minutes })
  }
}

export const AndroidSetupSection = ({
  facts,
  draft,
  disabled,
  onChange
}: {
  facts: SetupSettingsFacts['android']
  draft: SetupSettingsDraft
  disabled: boolean
  onChange: (change: Partial<SetupSettingsDraft>) => void
}) => {
  const t = useTranslations('auth.setupSettings.android')
  const idleText = useIdleText()
  const graphics = graphicsOptions(facts, t)
  const usableGpu = graphics.some(({ value, disabled: unusable }) => value !== softwareRendering && !unusable)
  const version = androidVersionOf(facts.image)
  return (
    <SettingsSection title={t('title')}>
      {graphics.length > 1 ? (
        <SettingsField
          label={t('graphics')}
          controlId='setup-graphics'
          description={t(usableGpu ? 'graphicsDescription' : 'graphicsNvidia')}
        >
          <SegmentedControl
            aria-label={t('graphics')}
            value={draft.renderDevice ?? softwareRendering}
            options={graphics}
            disabled={disabled}
            onValueChange={value => onChange({ renderDevice: value === softwareRendering ? null : value })}
          />
        </SettingsField>
      ) : null}
      <SettingsField
        label={t('idle')}
        controlId='setup-idle'
        description={t('idleDescription')}
        contentClassName='w-full max-w-56'
      >
        <Select
          value={String(draft.inactivityTimeoutSeconds)}
          disabled={disabled}
          onValueChange={value => onChange({ inactivityTimeoutSeconds: Number(value) })}
        >
          <SelectTrigger className='w-full'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {idleTimeouts(facts.inactivityTimeoutSeconds).map(seconds => (
              <SelectItem
                key={seconds}
                value={String(seconds)}
              >
                {idleText(seconds)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingsField>
      <SettingsField
        label={version ? t('download', { version }) : t('downloadImage')}
        controlId='setup-download'
        description={t('downloadDescription')}
      >
        <Switch
          checked={draft.downloadImage}
          disabled={disabled}
          onCheckedChange={downloadImage => onChange({ downloadImage })}
        />
      </SettingsField>
      {facts.phonesSupported ? (
        <SettingsField
          label={t('phones')}
          controlId='setup-phones'
          description={t('phonesDescription')}
        >
          <Switch
            checked={draft.connectPhones}
            disabled={disabled}
            onCheckedChange={connectPhones => onChange({ connectPhones })}
          />
        </SettingsField>
      ) : null}
    </SettingsSection>
  )
}
