import { sourceLocale } from '@/i18n/locales'
import { passwordMinimumLengthLimits } from '@/shared/model/settings/password-minimum-length'
import { isViewerStreamingPreset, type ViewerStreamingPreset } from '@/shared/model/settings/viewer-streaming-preset'
import type { ScrcpyTransport } from '@/shared/contracts/application'
import type { OrchestratorSettingsResponse, WebSettingsResponse } from '@/shared/contracts/ui-settings'
import type { AndroidContainerSecuritySettings, AndroidRenderingSettings } from '@rebroid/core/android/redroid-runtime'

export interface OrchestratorUiSettings {
  androidRendering: AndroidRenderingSettings
  androidContainerSecurity: AndroidContainerSecuritySettings
  orchestratorApiUrl: string
  defaultContainerImage: string
  dockerImageRegistry: string | null
  defaultInactivityTimeoutSeconds: number
  maxApkUploadSizeMb: number
  appListRefreshIntervalSeconds: number
  removeRuntimeOnStop: boolean
  removeDataOnDelete: boolean
  scrcpyTransport: ScrcpyTransport
  defaultViewerPreset: ViewerStreamingPreset
  defaultViewerBitrateMbps: number
  defaultViewerMaxFps: number
  defaultViewerMaxSize: number
  defaultViewerIFrameInterval: number
  defaultViewerKeyboardCaptureEnabled: boolean
  defaultViewerSoundEnabled: boolean
  aiContextualSuggestionsEnabled: boolean
  auditRetentionDays: number
  passwordMinimumLength: number
  services: OptionalServicesUiSettings
}

export interface OptionalServiceUiSettings {
  endpoint: string | null
  timeoutMs: number
}

export interface OcrServiceUiSettings extends OptionalServiceUiSettings {
  maxImageDimension: number
  minConfidence: number
  language: string
}

export interface OptionalServicesUiSettings {
  ocr: OcrServiceUiSettings
  firewall: OptionalServiceUiSettings
}

export type GeneralUiSettings = Pick<
  OrchestratorUiSettings,
  | 'appListRefreshIntervalSeconds'
  | 'defaultViewerPreset'
  | 'defaultViewerBitrateMbps'
  | 'defaultViewerMaxFps'
  | 'defaultViewerMaxSize'
  | 'defaultViewerIFrameInterval'
  | 'defaultViewerKeyboardCaptureEnabled'
  | 'defaultViewerSoundEnabled'
>

export const pickGeneralUiSettings = (settings: GeneralUiSettings): GeneralUiSettings => ({
  appListRefreshIntervalSeconds: settings.appListRefreshIntervalSeconds,
  defaultViewerPreset: settings.defaultViewerPreset,
  defaultViewerBitrateMbps: settings.defaultViewerBitrateMbps,
  defaultViewerMaxFps: settings.defaultViewerMaxFps,
  defaultViewerMaxSize: settings.defaultViewerMaxSize,
  defaultViewerIFrameInterval: settings.defaultViewerIFrameInterval,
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

export const defaultOrchestratorUiSettings: OrchestratorUiSettings = {
  androidRendering: { mode: 'software', renderDevice: null },
  androidContainerSecurity: { profile: 'privileged', cgroupnsMode: 'private' },
  orchestratorApiUrl: 'http://localhost:4100',
  defaultContainerImage: 'redroid/redroid:14.0.0-latest',
  dockerImageRegistry: null,
  defaultInactivityTimeoutSeconds: 900,
  maxApkUploadSizeMb: 512,
  appListRefreshIntervalSeconds: 5,
  removeRuntimeOnStop: false,
  removeDataOnDelete: true,
  scrcpyTransport: 'webrtc',
  defaultViewerPreset: 'low-latency',
  defaultViewerBitrateMbps: 16,
  defaultViewerMaxFps: 60,
  defaultViewerMaxSize: 0,
  defaultViewerIFrameInterval: 1,
  defaultViewerKeyboardCaptureEnabled: false,
  defaultViewerSoundEnabled: true,
  aiContextualSuggestionsEnabled: true,
  auditRetentionDays: 30,
  passwordMinimumLength: passwordMinimumLengthLimits.default,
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

export const defaultWebSettingsResponse: WebSettingsResponse = {
  appListRefreshIntervalSeconds: defaultOrchestratorUiSettings.appListRefreshIntervalSeconds,
  removeDataOnDelete: defaultOrchestratorUiSettings.removeDataOnDelete,
  defaultViewerPreset: defaultOrchestratorUiSettings.defaultViewerPreset,
  defaultViewerBitrateMbps: defaultOrchestratorUiSettings.defaultViewerBitrateMbps,
  defaultViewerMaxFps: defaultOrchestratorUiSettings.defaultViewerMaxFps,
  defaultViewerMaxSize: defaultOrchestratorUiSettings.defaultViewerMaxSize,
  defaultViewerIFrameInterval: defaultOrchestratorUiSettings.defaultViewerIFrameInterval,
  defaultViewerKeyboardCaptureEnabled: defaultOrchestratorUiSettings.defaultViewerKeyboardCaptureEnabled,
  defaultViewerSoundEnabled: defaultOrchestratorUiSettings.defaultViewerSoundEnabled,
  aiContextualSuggestionsEnabled: defaultOrchestratorUiSettings.aiContextualSuggestionsEnabled,
  auditRetentionDays: defaultOrchestratorUiSettings.auditRetentionDays,
  passwordMinimumLength: defaultOrchestratorUiSettings.passwordMinimumLength,
  defaultLocale: sourceLocale
}

export const defaultRuntimeSettingsResponse: OrchestratorSettingsResponse = {
  androidRendering: defaultOrchestratorUiSettings.androidRendering,
  androidContainerSecurity: defaultOrchestratorUiSettings.androidContainerSecurity,
  defaultContainerImage: defaultOrchestratorUiSettings.defaultContainerImage,
  dockerImageRegistry: defaultOrchestratorUiSettings.dockerImageRegistry,
  removeRuntimeOnStop: defaultOrchestratorUiSettings.removeRuntimeOnStop,
  defaultScrcpyTransport: defaultOrchestratorUiSettings.scrcpyTransport,
  defaultInactivityTimeoutSeconds: defaultOrchestratorUiSettings.defaultInactivityTimeoutSeconds,
  maxApkUploadSizeMb: defaultOrchestratorUiSettings.maxApkUploadSizeMb,
  services: defaultOrchestratorUiSettings.services
}

const normalizeEndpoint = (value: unknown) => {
  if (typeof value !== 'string') return null
  const normalized = value.trim()
  return normalized.length > 0 ? normalized : null
}

const normalizeServices = (value: Partial<OrchestratorSettingsResponse['services']> | undefined) => {
  const defaults = defaultOrchestratorUiSettings.services
  const ocr = value?.ocr
  const firewall = value?.firewall
  return {
    ocr: {
      endpoint: normalizeEndpoint(ocr?.endpoint) ?? defaults.ocr.endpoint,
      timeoutMs: Number(ocr?.timeoutMs) || defaults.ocr.timeoutMs,
      maxImageDimension: Number(ocr?.maxImageDimension) || defaults.ocr.maxImageDimension,
      minConfidence: typeof ocr?.minConfidence === 'number' ? ocr.minConfidence : defaults.ocr.minConfidence,
      language: ocr?.language?.trim() || defaults.ocr.language
    },
    firewall: {
      endpoint:
        firewall?.endpoint === null ? null : (normalizeEndpoint(firewall?.endpoint) ?? defaults.firewall.endpoint),
      timeoutMs: Number(firewall?.timeoutMs) || defaults.firewall.timeoutMs
    }
  }
}

export const normalizeOrchestratorUiSettings = (
  web: Partial<WebSettingsResponse>,
  orchestrator: Partial<OrchestratorSettingsResponse>,
  orchestratorApiUrl = defaultOrchestratorUiSettings.orchestratorApiUrl
): OrchestratorUiSettings => ({
  androidRendering: orchestrator.androidRendering ?? defaultOrchestratorUiSettings.androidRendering,
  androidContainerSecurity:
    orchestrator.androidContainerSecurity ?? defaultOrchestratorUiSettings.androidContainerSecurity,
  orchestratorApiUrl,
  appListRefreshIntervalSeconds:
    Number(web.appListRefreshIntervalSeconds) || defaultOrchestratorUiSettings.appListRefreshIntervalSeconds,
  removeRuntimeOnStop: orchestrator.removeRuntimeOnStop === true,
  removeDataOnDelete:
    typeof web.removeDataOnDelete === 'boolean'
      ? web.removeDataOnDelete
      : defaultOrchestratorUiSettings.removeDataOnDelete,
  defaultViewerPreset: isViewerStreamingPreset(web.defaultViewerPreset)
    ? web.defaultViewerPreset
    : defaultOrchestratorUiSettings.defaultViewerPreset,
  defaultViewerBitrateMbps:
    Number(web.defaultViewerBitrateMbps) || defaultOrchestratorUiSettings.defaultViewerBitrateMbps,
  defaultViewerMaxFps: 60,
  defaultViewerMaxSize: 0,
  defaultViewerIFrameInterval: 1,
  defaultViewerKeyboardCaptureEnabled:
    typeof web.defaultViewerKeyboardCaptureEnabled === 'boolean'
      ? web.defaultViewerKeyboardCaptureEnabled
      : defaultOrchestratorUiSettings.defaultViewerKeyboardCaptureEnabled,
  defaultViewerSoundEnabled:
    typeof web.defaultViewerSoundEnabled === 'boolean'
      ? web.defaultViewerSoundEnabled
      : defaultOrchestratorUiSettings.defaultViewerSoundEnabled,
  aiContextualSuggestionsEnabled:
    typeof web.aiContextualSuggestionsEnabled === 'boolean'
      ? web.aiContextualSuggestionsEnabled
      : defaultOrchestratorUiSettings.aiContextualSuggestionsEnabled,
  auditRetentionDays:
    typeof web.auditRetentionDays === 'number'
      ? web.auditRetentionDays
      : defaultOrchestratorUiSettings.auditRetentionDays,
  passwordMinimumLength:
    typeof web.passwordMinimumLength === 'number'
      ? web.passwordMinimumLength
      : defaultOrchestratorUiSettings.passwordMinimumLength,
  defaultContainerImage:
    orchestrator.defaultContainerImage?.trim() || defaultOrchestratorUiSettings.defaultContainerImage,
  dockerImageRegistry: orchestrator.dockerImageRegistry?.trim() || defaultOrchestratorUiSettings.dockerImageRegistry,
  defaultInactivityTimeoutSeconds:
    typeof orchestrator.defaultInactivityTimeoutSeconds === 'number'
      ? orchestrator.defaultInactivityTimeoutSeconds
      : defaultOrchestratorUiSettings.defaultInactivityTimeoutSeconds,
  maxApkUploadSizeMb: Number(orchestrator.maxApkUploadSizeMb) || defaultOrchestratorUiSettings.maxApkUploadSizeMb,
  scrcpyTransport:
    orchestrator.defaultScrcpyTransport === 'websocket' || orchestrator.defaultScrcpyTransport === 'webrtc'
      ? orchestrator.defaultScrcpyTransport
      : defaultOrchestratorUiSettings.scrcpyTransport,
  services: normalizeServices(orchestrator.services)
})
