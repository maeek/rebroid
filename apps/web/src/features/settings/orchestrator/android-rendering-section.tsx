import { isDrmRenderDevice, type AndroidRenderingSettings } from '@rebroid/android-application-core/redroid-runtime'
import { Input } from '@/components/ui/input'
import { SegmentedControl, SegmentedControlPlaceholder } from '@/components/ui/segmented-control'
import { StatusBadge } from '@/components/ui/status-badge'
import { renderDeviceError } from '@/shared/contracts/android-rendering-settings'
import { SettingsField, SettingsItem, SettingsSection } from '@/shared/ui/settings/settings-layout'

const gpuSetupHref = 'https://github.com/maeek/rebroid/blob/main/docs/deployment.md#android-gpu-rendering-on-linux'

const renderingModes = [
  { value: 'software', label: 'Software' },
  { value: 'host', label: 'Host GPU' }
] as const

const plural = (count: number, singular: string, pluralForm = `${singular}s`) =>
  `${count} ${count === 1 ? singular : pluralForm}`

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
        <StatusBadge tone='success'>{`All ${plural(total, 'runtime')} match`}</StatusBadge>
      ) : null}
      {different > 0 ? (
        <StatusBadge tone='warning'>{`${plural(different, 'runtime')} ${different === 1 ? 'needs' : 'need'} a restart`}</StatusBadge>
      ) : null}
      {unknown > 0 ? <StatusBadge>{`${plural(unknown, 'runtime')} not recorded`}</StatusBadge> : null}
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
}) => (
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
