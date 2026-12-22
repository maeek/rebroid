'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { NumberInput } from '@/components/ui/number-input'
import { Switch } from '@/components/ui/switch'
import { keepRunningSeconds, maxIdleMinutes, minutesText, secondsText } from '@/shared/model/settings/idle-timeout'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { SettingsField } from '@/shared/ui/settings/settings-layout'

const keepRunning = String(keepRunningSeconds)

/** When an idle device stops: a switch for "never", and otherwise the minutes. The draft holds seconds. */
export const AppInactivityTimeoutField = ({
  values,
  modified,
  onChange,
  timeoutError,
  disabled
}: {
  values: { inactivityTimeoutSeconds: string }
  modified?: Partial<Record<'inactivityTimeoutSeconds', boolean>>
  onChange: (patch: { inactivityTimeoutSeconds: string }) => void
  timeoutError?: string
  disabled?: boolean
}) => {
  const t = useTranslations('applications.components.lifecycle')
  const keepsRunning = values.inactivityTimeoutSeconds === keepRunning
  // What turning the switch off returns to.
  const [timeout, setTimeout] = useState(
    keepsRunning
      ? String(defaultOrchestratorUiSettings.defaultInactivityTimeoutSeconds)
      : values.inactivityTimeoutSeconds
  )
  return (
    <>
      <SettingsField
        label={t('keepRunning')}
        modified={modified && Boolean(modified.inactivityTimeoutSeconds && keepsRunning)}
        error={keepsRunning ? timeoutError : undefined}
        description={t('keepRunningDescription')}
      >
        <Switch
          checked={keepsRunning}
          disabled={disabled}
          onCheckedChange={checked => {
            if (checked) setTimeout(values.inactivityTimeoutSeconds)
            onChange({ inactivityTimeoutSeconds: checked ? keepRunning : timeout })
          }}
        />
      </SettingsField>
      <SettingsField
        label={t('inactivityTimeout')}
        modified={modified && Boolean(modified.inactivityTimeoutSeconds && !keepsRunning)}
        error={keepsRunning ? undefined : timeoutError}
        description={keepsRunning ? t('inactivityTimeoutKeepRunning') : t('inactivityTimeoutDescription')}
      >
        <NumberInput
          name='inactivityTimeoutSeconds'
          disabled={disabled || keepsRunning}
          value={minutesText(keepsRunning ? timeout : values.inactivityTimeoutSeconds)}
          required
          min={0}
          max={maxIdleMinutes}
          step='any'
          unit={t('minutes')}
          onChange={event => onChange({ inactivityTimeoutSeconds: secondsText(event.target.value) })}
        />
      </SettingsField>
    </>
  )
}
