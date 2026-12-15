import { isDrmRenderDevice, type AndroidRenderingSettings } from '@rebroid/core/android/redroid-runtime'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { SegmentedControl, SegmentedControlPlaceholder } from '@/components/ui/segmented-control'
import { renderDeviceError } from '@/shared/contracts/android-rendering-settings'
import { SettingsField, SettingsItem, SettingsSection } from '@/shared/ui/settings/settings-layout'

const gpuSetupHref = 'https://github.com/maeek/rebroid/blob/main/docs/deployment.md#android-gpu-rendering-on-linux'

const RuntimeMatchStatus = ({
  appliedSettings,
  savedSettings
}: {
  appliedSettings: (AndroidRenderingSettings | null)[]
  savedSettings: AndroidRenderingSettings
}) => {
  const unknown = appliedSettings.filter(setting => !setting).length
  const different = appliedSettings.filter(
    setting =>
      setting &&
      (setting.mode !== savedSettings.mode ||
        (savedSettings.mode === 'host' && setting.renderDevice !== savedSettings.renderDevice))
  ).length
  const total = appliedSettings.length
  const t = useTranslations('settingsOrchestrator.runtime.rendering')
  return (
    <div className='flex flex-wrap items-center gap-2'>
      {different === 0 && unknown === 0 ? <Badge variant='success'>{t('allMatch', { count: total })}</Badge> : null}
      {different > 0 ? <Badge variant='warning'>{t('needRestart', { count: different })}</Badge> : null}
      {unknown > 0 ? <Badge>{t('notRecorded', { count: unknown })}</Badge> : null}
    </div>
  )
}

export const AndroidRenderingSection = ({
  settings,
  savedSettings,
  appliedSettings,
  loading,
  disabled,
  onChange
}: {
  settings: AndroidRenderingSettings
  savedSettings: AndroidRenderingSettings
  appliedSettings?: (AndroidRenderingSettings | null)[] | null
  loading: boolean
  disabled: boolean
  onChange: (settings: AndroidRenderingSettings) => void
}) => {
  const t = useTranslations('settingsOrchestrator.runtime.rendering')
  const renderingModes = [
    { value: 'software', label: t('software') },
    { value: 'host', label: t('host') }
  ] as const
  return (
    <SettingsSection
      title={t('title')}
      description={t('description')}
    >
      <SettingsField
        label={t('mode')}
        modified={!loading && settings.mode !== savedSettings.mode}
        controlId='runtime-rendering-mode'
        description={t.rich('modeDescription', {
          link: chunks => (
            <a
              className='text-primary underline-offset-2 hover:underline'
              href={gpuSetupHref}
            >
              {chunks}
            </a>
          )
        })}
      >
        {loading ? (
          <SegmentedControlPlaceholder options={renderingModes} />
        ) : (
          <SegmentedControl
            aria-label={t('mode')}
            value={settings.mode}
            options={renderingModes}
            disabled={disabled}
            onValueChange={mode =>
              onChange({
                mode,
                renderDevice: isDrmRenderDevice(settings.renderDevice)
                  ? settings.renderDevice
                  : savedSettings.renderDevice
              })
            }
          />
        )}
      </SettingsField>
      {settings.mode === 'host' && !loading ? (
        <SettingsField
          label={t('device')}
          modified={settings.renderDevice !== savedSettings.renderDevice}
          controlId='runtime-gpu-render-device'
          description={t('deviceDescription')}
          error={isDrmRenderDevice(settings.renderDevice) ? undefined : renderDeviceError}
          contentClassName='w-full max-w-64'
          required
        >
          <Input
            className='w-full'
            value={settings.renderDevice ?? ''}
            placeholder={'/dev/dri/renderD128'}
            autoComplete='off'
            spellCheck={false}
            disabled={disabled}
            required
            onChange={event => onChange({ mode: 'host', renderDevice: event.target.value || null })}
          />
        </SettingsField>
      ) : null}
      {!loading && (appliedSettings?.length || savedSettings.mode === 'host') ? (
        <SettingsItem
          description={
            <div className='flex flex-wrap items-center gap-x-3 gap-y-2'>
              {appliedSettings?.length ? (
                <RuntimeMatchStatus
                  appliedSettings={appliedSettings}
                  savedSettings={savedSettings}
                />
              ) : null}
              <span>
                {savedSettings.mode === 'host' ? `${t('unverified')} ` : null}
                {t('applyHint')}
              </span>
            </div>
          }
        />
      ) : null}
    </SettingsSection>
  )
}
