import type { FormEventHandler } from 'react'
import { IconArrowRight } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NumericUnitInput } from '@/components/ui/numeric-unit-input'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { runtimeSettingsLimits } from '@/shared/contracts/ui-settings'
import {
  defaultOrchestratorUiSettings,
  type OrchestratorUiSettings
} from '@/shared/model/settings/orchestrator-ui-settings'
import { ResourceLink } from '@/shared/ui/resource-link'
import { RuntimeImagePicker } from '@/shared/ui/runtime-image/runtime-image-picker'
import { SettingsField, SettingsItem, SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import { AndroidRenderingSection } from './android-rendering-section'
import type { PlatformImage } from '@/shared/contracts/platform'
import type { AndroidRenderingSettings } from '@rebroid/android-application-core/redroid-runtime'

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
}) => (
  <form
    id='runtime-defaults-form'
    aria-label='Runtime defaults'
    className='min-w-0'
    onSubmit={onSubmit}
  >
    <SettingsSections>
      <SettingsSection
        title='Runtime image'
        description='The ReDroid image new and restarted apps use.'
      >
        <SettingsField
          label='Default image'
          modified={!loading && settings.defaultContainerImage !== savedSettings.defaultContainerImage}
          controlId='runtime-default-image'
          description='Used when an app has no image override. Pick a local image or enter a reference.'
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
          label='Image registry'
          modified={!loading && settings.dockerImageRegistry !== savedSettings.dockerImageRegistry}
          controlId='runtime-image-registry'
          description={
            <>
              Optional prefix for image names without a registry host, such as <code>registry.local:5000</code>.
            </>
          }
          wide
        >
          {loading ? (
            <Skeleton className='touch-control h-9 w-full' />
          ) : (
            <Input
              className='w-full'
              value={settings.dockerImageRegistry ?? ''}
              disabled={disabled}
              placeholder='None (Docker Hub)'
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

      <SettingsSection
        title='Lifecycle'
        description='When idle apps stop and what stopping removes.'
      >
        <SettingsField
          label='Keep devices running'
          modified={!loading && keepRunning(settings) !== keepRunning(savedSettings)}
          controlId='runtime-keep-running'
          description='Idle apps keep running until someone stops them. Apps can override this.'
        >
          {loading ? (
            <Skeleton className='h-5 w-9 rounded-full' />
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
          label='Stop inactive apps after'
          modified={
            !loading &&
            !keepRunning(settings) &&
            settings.defaultInactivityTimeoutSeconds !== savedSettings.defaultInactivityTimeoutSeconds
          }
          controlId='runtime-inactivity-timeout'
          description={
            keepRunning(settings) ? 'Turn off Keep devices running to set a timeout.' : 'Apps can override this.'
          }
        >
          {loading ? (
            <Skeleton className='touch-control h-9 w-28' />
          ) : (
            <NumericUnitInput
              className='w-28'
              unit='minutes'
              value={
                keepRunning(settings)
                  ? timeoutAfterKeepRunning(savedSettings) / secondsPerMinute
                  : settings.defaultInactivityTimeoutSeconds / secondsPerMinute
              }
              disabled={disabled || keepRunning(settings)}
              min={1}
              max={1440}
              type='number'
              onChange={event =>
                onSettingsChange({
                  defaultInactivityTimeoutSeconds: Math.round(
                    numberValue(Number(event.target.value) * secondsPerMinute, settings.defaultInactivityTimeoutSeconds)
                  )
                })
              }
            />
          )}
        </SettingsField>
        <SettingsField
          label='Free Docker resources when an app stops'
          modified={!loading && settings.removeRuntimeOnStop !== savedSettings.removeRuntimeOnStop}
          controlId='runtime-cleanup-on-stop'
          description='Removes the app’s container, network, and temporary volumes after a manual stop or inactivity timeout. Persistent profiles are kept.'
        >
          {loading ? (
            <Skeleton className='h-5 w-9 rounded-full' />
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
        title='Uploads'
        description='Limits for APKs added to the platform.'
      >
        <SettingsField
          label='Max APK size'
          modified={!loading && settings.maxApkUploadSizeMb !== savedSettings.maxApkUploadSizeMb}
          controlId='runtime-max-apk-size'
          description='Applies to every APK upload.'
        >
          {loading ? (
            <Skeleton className='touch-control h-9 w-28' />
          ) : (
            <NumericUnitInput
              className='w-28'
              unit='MB'
              value={settings.maxApkUploadSizeMb}
              disabled={disabled}
              min={1}
              max={runtimeSettingsLimits.maxApkUploadSizeMb.max}
              type='number'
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
        title='Docker cleanup'
        description='Housekeeping for the Docker host runs on its own.'
      >
        <SettingsItem
          title='Images, containers, networks and volumes'
          description='Run cleanup now or on a schedule from Maintenance tasks.'
        >
          <ResourceLink
            href='/platform/scheduler'
            className='inline-flex min-h-8 items-center gap-1.5 text-sm whitespace-nowrap'
          >
            Open maintenance tasks
            <IconArrowRight
              aria-hidden='true'
              className='size-4'
            />
          </ResourceLink>
        </SettingsItem>
      </SettingsSection>

      <SettingsSection
        tone='danger'
        title='Danger zone'
        description='Settings and actions that delete data.'
      >
        <SettingsField
          label='Delete app data when an app is removed'
          modified={!loading && settings.removeDataOnDelete !== savedSettings.removeDataOnDelete}
          controlId='runtime-remove-app-data'
          description='Persistent storage and stored APKs are deleted permanently. Turn off to keep them.'
        >
          {loading ? (
            <Skeleton className='h-5 w-9 rounded-full' />
          ) : (
            <Switch
              checked={settings.removeDataOnDelete}
              disabled={disabled}
              onCheckedChange={removeDataOnDelete => onSettingsChange({ removeDataOnDelete })}
            />
          )}
        </SettingsField>
        <SettingsItem
          title='Restore runtime defaults'
          description='Discards unsaved edits and immediately restores the values on this page and optional service connections. The app data setting above is kept.'
        >
          <Button
            type='button'
            variant='danger-ghost'
            size='sm'
            disabled={loading || disabled || !onRestore}
            onClick={onRestore}
          >
            Restore defaults…
          </Button>
        </SettingsItem>
      </SettingsSection>
    </SettingsSections>
  </form>
)
