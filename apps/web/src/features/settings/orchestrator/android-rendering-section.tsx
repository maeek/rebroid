import { isDrmRenderDevice, type AndroidRenderingSettings } from '@rebroid/core/android/redroid-runtime'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { SegmentedControl, SegmentedControlPlaceholder } from '@/components/ui/segmented-control'
import { countLabel } from '@/lib/plural'
import { SettingsField, SettingsItem, SettingsSection } from '@/shared/ui/settings/settings-layout'

const gpuSetupHref = 'https://github.com/maeek/rebroid/blob/main/docs/deployment.md#android-gpu-rendering-on-linux'

const renderingModes = [
  { value: 'software', label: 'Software' },
  { value: 'host', label: 'Host GPU' }
] as const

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
  return (
    <div className='flex flex-wrap items-center gap-2'>
      {different === 0 && unknown === 0 ? (
        <Badge variant='success'>{`All ${countLabel(total, 'runtime')} match`}</Badge>
      ) : null}
      {different > 0 ? (
        <Badge variant='warning'>{`${countLabel(different, 'runtime')} ${different === 1 ? 'needs' : 'need'} a restart`}</Badge>
      ) : null}
      {unknown > 0 ? <Badge>{`${countLabel(unknown, 'runtime')} not recorded`}</Badge> : null}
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
  const renderDeviceError = useTranslations('sharedModel.androidRendering')('renderDeviceError')
  return (
    <SettingsSection
      title='Rendering'
      description='How ReDroid draws Android apps. Running apps keep their mode until they restart.'
    >
      <SettingsField
        label='Rendering mode'
        modified={!loading && settings.mode !== savedSettings.mode}
        controlId='runtime-rendering-mode'
        description={
          <>
            Software works everywhere. Host GPU is faster and needs{' '}
            <a
              className='text-primary underline-offset-2 hover:underline'
              href={gpuSetupHref}
            >
              host setup
            </a>
            .
          </>
        }
      >
        {loading ? (
          <SegmentedControlPlaceholder options={renderingModes} />
        ) : (
          <SegmentedControl
            aria-label='Rendering mode'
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
          label='GPU render device'
          modified={settings.renderDevice !== savedSettings.renderDevice}
          controlId='runtime-gpu-render-device'
          description='DRM render node on the Linux host running Docker.'
          error={isDrmRenderDevice(settings.renderDevice) ? undefined : renderDeviceError}
          contentClassName='w-full max-w-64'
          required
        >
          <Input
            className='w-full'
            value={settings.renderDevice ?? ''}
            placeholder='/dev/dri/renderD128'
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
                {savedSettings.mode === 'host' ? 'Hardware rendering is unverified. ' : null}
                Stop and start an app to apply the saved mode. Persistent profiles are kept.
              </span>
            </div>
          }
        />
      ) : null}
    </SettingsSection>
  )
}
