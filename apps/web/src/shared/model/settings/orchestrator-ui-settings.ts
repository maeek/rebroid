import { defaultRedroidImage } from '@rebroid/core/android/redroid-runtime'
import { sourceLocale } from '@/i18n/locales'
import { passwordMinimumLengthLimits } from '@/shared/model/settings/password-minimum-length'
import { viewerStreamingPresetBitrates } from '@/shared/model/settings/viewer-streaming-preset'
import type { OrchestratorSettingsResponse, WebSettingsResponse } from '@/shared/contracts/ui-settings'

export type OrchestratorUiSettings = OrchestratorSettingsResponse &
  Omit<WebSettingsResponse, 'defaultLocale'> & { orchestratorApiUrl: string }

export type OptionalServicesUiSettings = OrchestratorSettingsResponse['services']
export type OptionalServiceUiSettings = OptionalServicesUiSettings['firewall']
export type OcrServiceUiSettings = OptionalServicesUiSettings['ocr']

export type GeneralUiSettings = Pick<
  OrchestratorUiSettings,
  | 'appListRefreshIntervalSeconds'
  | 'defaultViewerPreset'
  | 'defaultViewerBitrateMbps'
  | 'defaultViewerKeyboardCaptureEnabled'
  | 'defaultViewerSoundEnabled'
>

export const pickGeneralUiSettings = (settings: GeneralUiSettings): GeneralUiSettings => ({
  appListRefreshIntervalSeconds: settings.appListRefreshIntervalSeconds,
  defaultViewerPreset: settings.defaultViewerPreset,
  defaultViewerBitrateMbps: settings.defaultViewerBitrateMbps,
  defaultViewerKeyboardCaptureEnabled: settings.defaultViewerKeyboardCaptureEnabled,
  defaultViewerSoundEnabled: settings.defaultViewerSoundEnabled
})

type RuntimeUiSettings = Pick<
  OrchestratorUiSettings,
  | 'removeRuntimeOnStop'
  | 'defaultContainerImage'
  | 'dockerImageRegistry'
  | 'defaultInactivityTimeoutSeconds'
  | 'maxApkUploadSizeMb'
  | 'services'
>

type RuntimeAdminUiSettings = RuntimeUiSettings &
  Pick<OrchestratorUiSettings, 'androidRendering' | 'androidContainerSecurity' | 'removeDataOnDelete'>

export type RuntimeUiSettingsPatch = Partial<Omit<RuntimeAdminUiSettings, 'services'>> & {
  services?: Partial<OptionalServicesUiSettings>
}

export type AiUiSettings = Pick<OrchestratorUiSettings, 'aiContextualSuggestionsEnabled'>

export const defaultWebSettingsResponse: WebSettingsResponse = {
  appListRefreshIntervalSeconds: 5,
  removeDataOnDelete: true,
  defaultViewerPreset: 'low-latency',
  defaultViewerBitrateMbps: viewerStreamingPresetBitrates['low-latency'],
  defaultViewerKeyboardCaptureEnabled: false,
  defaultViewerSoundEnabled: true,
  aiContextualSuggestionsEnabled: true,
  auditRetentionDays: 30,
  passwordMinimumLength: passwordMinimumLengthLimits.default,
  defaultLocale: sourceLocale
}

export const defaultRuntimeSettingsResponse: OrchestratorSettingsResponse = {
  androidRendering: { mode: 'software', renderDevice: null },
  androidContainerSecurity: { profile: 'privileged', cgroupnsMode: 'private' },
  defaultContainerImage: defaultRedroidImage,
  dockerImageRegistry: null,
  removeRuntimeOnStop: false,
  defaultInactivityTimeoutSeconds: 900,
  maxApkUploadSizeMb: 512,
  services: {
    ocr: {
      endpoint: null,
      timeoutMs: 15000,
      maxImageDimension: 1600,
      minConfidence: 0.4,
      language: 'en'
    },
    firewall: {
      endpoint: '/run/rebroid-firewall/agent.sock',
      timeoutMs: 5000
    }
  }
}

/** Joins the settings that web and the orchestrator each store. Both have checked their own half. */
export const joinUiSettings = (
  { defaultLocale: _defaultLocale, ...web }: WebSettingsResponse,
  orchestrator: OrchestratorSettingsResponse,
  orchestratorApiUrl = 'http://localhost:4100'
): OrchestratorUiSettings => ({ ...web, ...orchestrator, orchestratorApiUrl })

export const defaultOrchestratorUiSettings = joinUiSettings(defaultWebSettingsResponse, defaultRuntimeSettingsResponse)
