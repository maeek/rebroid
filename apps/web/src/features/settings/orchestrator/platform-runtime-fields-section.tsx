import type { FormEventHandler } from 'react'
import {
  IconAlertTriangle,
  IconArrowRight,
  IconBrandAndroid,
  IconPower,
  IconTrash,
  IconUpload
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NumberInput } from '@/components/ui/number-input'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { runtimeSettingsLimits } from '@/shared/contracts/ui-settings'
import {
  defaultOrchestratorUiSettings,
  type OrchestratorUiSettings
} from '@/shared/model/settings/orchestrator-ui-settings'
import { pagePath } from '@/shared/navigation/path'
import { ResourceLink } from '@/shared/ui/resource-link'
import { RuntimeImagePicker } from '@/shared/ui/runtime-image/runtime-image-picker'
import { SettingsField, SettingsItem, SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import { AndroidContainerSecuritySection } from './android-container-security-section'
import { AndroidRenderingSection } from './android-rendering-section'
import type { PlatformImage } from '@/shared/contracts/platform'
import type { AndroidRenderingSettings } from '@rebroid/core/android/redroid-runtime'

const numberValue = (value: number, fallback: number) => (Number.isFinite(value) ? value : fallback)
const secondsPerMinute = 60
/** The runtime contract's "keep running until someone stops it" timeout. */
const keepRunningTimeoutSeconds = runtimeSettingsLimits.defaultInactivityTimeoutSeconds.min
const keepRunning = (settings: OrchestratorUiSettings) =>
  settings.defaultInactivityTimeoutSeconds === keepRunningTimeoutSeconds
/** The timeout to offer when keep-running is turned off: the saved one, or the platform default. */
const timeoutAfterKeepRunning = (savedSettings: OrchestratorUiSettings) =>
  savedSettings.defaultInactivityTimeoutSeconds > 0
    ? savedSettings.defaultInactivityTimeoutSeconds
    : defaultOrchestratorUiSettings.defaultInactivityTimeoutSeconds

export const PlatformRuntimeFieldsSection = ({
  images,
  settings,
  savedSettings = settings,
  savedRenderingSettings = settings.androidRendering,
  appliedRenderingSettings,
  onSettingsChange,
  onSubmit,
  onRestore,
  loading = false,
  disabled = false
}: {
  images: PlatformImage[]
  settings: OrchestratorUiSettings
  savedSettings?: OrchestratorUiSettings
  savedRenderingSettings?: AndroidRenderingSettings
  appliedRenderingSettings?: (AndroidRenderingSettings | null)[] | null
  onSettingsChange: (patch: Partial<OrchestratorUiSettings>) => void
  onSubmit?: FormEventHandler<HTMLFormElement>
  onRestore?: () => void
  loading?: boolean
  disabled?: boolean
}) => {
  const t = useTranslations('settingsOrchestrator.runtime')
  return (
    <form
      id='runtime-defaults-form'
      aria-label={t('formLabel')}
      className='min-w-0'
      onSubmit={onSubmit}
    >
      <SettingsSections>
        <SettingsSection
          icon={<IconBrandAndroid />}
          title={t('image.title')}
          description={t('image.description')}
        >
          <SettingsField
            label={t('image.defaultImage')}
            modified={!loading && settings.defaultContainerImage !== savedSettings.defaultContainerImage}
            controlId='runtime-default-image'
            description={t('image.defaultImageDescription')}
            wide
          >
            {loading ? (
              <Skeleton className='touch-control h-9 w-full' />
            ) : (
              <RuntimeImagePicker
                allowCustomReference
                images={images}
                value={settings.defaultContainerImage}
                disabled={disabled}
                onChange={defaultContainerImage => onSettingsChange({ defaultContainerImage })}
              />
            )}
          </SettingsField>
          <SettingsField
            label={t('image.registry')}
            modified={!loading && settings.dockerImageRegistry !== savedSettings.dockerImageRegistry}
            controlId='runtime-image-registry'
            description={t.rich('image.registryDescription', { code: chunks => <code>{chunks}</code> })}
            wide
          >
            {loading ? (
              <Skeleton className='touch-control h-9 w-full' />
            ) : (
              <Input
                className='w-full'
                value={settings.dockerImageRegistry ?? ''}
                disabled={disabled}
                placeholder={t('image.registryPlaceholder')}
                autoComplete='off'
                spellCheck={false}
                onChange={event => onSettingsChange({ dockerImageRegistry: event.target.value.trim() || null })}
              />
            )}
          </SettingsField>
        </SettingsSection>

        <AndroidRenderingSection
          settings={settings.androidRendering}
          savedSettings={savedRenderingSettings}
          appliedSettings={appliedRenderingSettings}
          loading={loading}
          disabled={disabled}
          onChange={androidRendering => onSettingsChange({ androidRendering })}
        />
        <AndroidContainerSecuritySection
          settings={settings.androidContainerSecurity}
          savedSettings={savedSettings.androidContainerSecurity}
          loading={loading}
          disabled={disabled}
          onChange={androidContainerSecurity => onSettingsChange({ androidContainerSecurity })}
        />

        <SettingsSection
          icon={<IconPower />}
          title={t('lifecycle.title')}
          description={t('lifecycle.description')}
        >
          <SettingsField
            label={t('lifecycle.keepRunning')}
            modified={!loading && keepRunning(settings) !== keepRunning(savedSettings)}
            controlId='runtime-keep-running'
            description={t('lifecycle.keepRunningDescription')}
          >
            {loading ? (
              <Skeleton className='h-6 w-10 rounded-full' />
            ) : (
              <Switch
                checked={keepRunning(settings)}
                disabled={disabled}
                onCheckedChange={checked =>
                  onSettingsChange({
                    defaultInactivityTimeoutSeconds: checked
                      ? keepRunningTimeoutSeconds
                      : timeoutAfterKeepRunning(savedSettings)
                  })
                }
              />
            )}
          </SettingsField>
          <SettingsField
            label={t('lifecycle.stopAfter')}
            modified={
              !loading &&
              !keepRunning(settings) &&
              settings.defaultInactivityTimeoutSeconds !== savedSettings.defaultInactivityTimeoutSeconds
            }
            controlId='runtime-inactivity-timeout'
            description={
              keepRunning(settings) ? t('lifecycle.stopAfterKeepRunning') : t('lifecycle.stopAfterDescription')
            }
          >
            {loading ? (
              <Skeleton className='touch-control h-9 w-44' />
            ) : (
              <NumberInput
                unit={t('lifecycle.minutes')}
                value={
                  keepRunning(settings)
                    ? timeoutAfterKeepRunning(savedSettings) / secondsPerMinute
                    : settings.defaultInactivityTimeoutSeconds / secondsPerMinute
                }
                disabled={disabled || keepRunning(settings)}
                min={1}
                max={1440}
                onChange={event =>
                  onSettingsChange({
                    defaultInactivityTimeoutSeconds: Math.round(
                      numberValue(
                        Number(event.target.value) * secondsPerMinute,
                        settings.defaultInactivityTimeoutSeconds
                      )
                    )
                  })
                }
              />
            )}
          </SettingsField>
          <SettingsField
            label={t('lifecycle.cleanupOnStop')}
            modified={!loading && settings.removeRuntimeOnStop !== savedSettings.removeRuntimeOnStop}
            controlId='runtime-cleanup-on-stop'
            description={t('lifecycle.cleanupOnStopDescription')}
          >
            {loading ? (
              <Skeleton className='h-6 w-10 rounded-full' />
            ) : (
              <Switch
                checked={settings.removeRuntimeOnStop}
                disabled={disabled}
                onCheckedChange={removeRuntimeOnStop => onSettingsChange({ removeRuntimeOnStop })}
              />
            )}
          </SettingsField>
        </SettingsSection>

        <SettingsSection
          icon={<IconUpload />}
          title={t('uploads.title')}
          description={t('uploads.description')}
        >
          <SettingsField
            label={t('uploads.maxApkSize')}
            modified={!loading && settings.maxApkUploadSizeMb !== savedSettings.maxApkUploadSizeMb}
            controlId='runtime-max-apk-size'
            description={t('uploads.maxApkSizeDescription')}
          >
            {loading ? (
              <Skeleton className='touch-control h-9 w-44' />
            ) : (
              <NumberInput
                unit='MB'
                value={settings.maxApkUploadSizeMb}
                disabled={disabled}
                min={1}
                max={runtimeSettingsLimits.maxApkUploadSizeMb.max}
                onChange={event =>
                  onSettingsChange({
                    maxApkUploadSizeMb: numberValue(Number(event.target.value), settings.maxApkUploadSizeMb)
                  })
                }
              />
            )}
          </SettingsField>
        </SettingsSection>

        <SettingsSection
          icon={<IconTrash />}
          title={t('dockerCleanup.title')}
          description={t('dockerCleanup.description')}
        >
          <SettingsItem
            title={t('dockerCleanup.itemTitle')}
            description={t('dockerCleanup.itemDescription')}
          >
            <ResourceLink
              href={pagePath('/admin/system/maintenance-tasks')}
              className='inline-flex min-h-8 items-center gap-1.5 text-sm whitespace-nowrap'
            >
              {t('dockerCleanup.open')}
              <IconArrowRight
                aria-hidden='true'
                className='size-4'
              />
            </ResourceLink>
          </SettingsItem>
        </SettingsSection>

        <SettingsSection
          icon={<IconAlertTriangle />}
          tone='danger'
          title={t('danger.title')}
          description={t('danger.description')}
        >
          <SettingsField
            label={t('danger.removeData')}
            modified={!loading && settings.removeDataOnDelete !== savedSettings.removeDataOnDelete}
            controlId='runtime-remove-app-data'
            description={t('danger.removeDataDescription')}
          >
            {loading ? (
              <Skeleton className='h-6 w-10 rounded-full' />
            ) : (
              <Switch
                checked={settings.removeDataOnDelete}
                disabled={disabled}
                onCheckedChange={removeDataOnDelete => onSettingsChange({ removeDataOnDelete })}
              />
            )}
          </SettingsField>
          <SettingsItem
            title={t('danger.restoreTitle')}
            description={t('danger.restoreDescription')}
          >
            <Button
              type='button'
              variant='danger-ghost'
              size='sm'
              disabled={loading || disabled || !onRestore}
              onClick={onRestore}
            >
              {t('danger.restore')}
            </Button>
          </SettingsItem>
        </SettingsSection>
      </SettingsSections>
    </form>
  )
}
