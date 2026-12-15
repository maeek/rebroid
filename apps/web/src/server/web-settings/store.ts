import { supportedLocaleOr } from '@/i18n/locales'
import { PublicActionError } from '@/server/errors/public-action-error'
import {
  readSettingsDocument,
  updateSettingsDocument,
  writeSettingsDocument
} from '@/server/persistence/settings-repository'
import { webSettingsLimits } from '@/shared/contracts/ui-settings'
import { defaultWebSettingsResponse } from '@/shared/model/settings/orchestrator-ui-settings'
import {
  isPasswordMinimumLength,
  passwordMinimumLengthError,
  passwordMinimumLengthLimits
} from '@/shared/model/settings/password-minimum-length'
import { isViewerStreamingPreset } from '@/shared/model/settings/viewer-streaming-preset'
import type { WebSettings } from './types'

const defaultWebSettings: WebSettings = defaultWebSettingsResponse

type Range = { min: number; max: number; step?: number }

const numberInRange = (value: unknown, fallback: number, { min, max, step = 1 }: Range) => {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return fallback
  const stepped = step === 1 ? Math.trunc(parsed) : Math.round(parsed / step) * step
  return Math.min(max, Math.max(min, stepped))
}

const normalize = (value: Partial<WebSettings>): WebSettings => ({
  appListRefreshIntervalSeconds: numberInRange(
    value.appListRefreshIntervalSeconds,
    defaultWebSettings.appListRefreshIntervalSeconds,
    webSettingsLimits.appListRefreshIntervalSeconds
  ),
  removeDataOnDelete:
    typeof value.removeDataOnDelete === 'boolean' ? value.removeDataOnDelete : defaultWebSettings.removeDataOnDelete,
  defaultViewerPreset: isViewerStreamingPreset(value.defaultViewerPreset)
    ? value.defaultViewerPreset
    : defaultWebSettings.defaultViewerPreset,
  defaultViewerBitrateMbps: numberInRange(
    value.defaultViewerBitrateMbps,
    defaultWebSettings.defaultViewerBitrateMbps,
    webSettingsLimits.defaultViewerBitrateMbps
  ),
  defaultViewerMaxFps: 60,
  defaultViewerMaxSize: 0,
  defaultViewerIFrameInterval: 1,
  defaultViewerKeyboardCaptureEnabled:
    typeof value.defaultViewerKeyboardCaptureEnabled === 'boolean'
      ? value.defaultViewerKeyboardCaptureEnabled
      : defaultWebSettings.defaultViewerKeyboardCaptureEnabled,
  defaultViewerSoundEnabled:
    typeof value.defaultViewerSoundEnabled === 'boolean'
      ? value.defaultViewerSoundEnabled
      : defaultWebSettings.defaultViewerSoundEnabled,
  aiContextualSuggestionsEnabled:
    typeof value.aiContextualSuggestionsEnabled === 'boolean'
      ? value.aiContextualSuggestionsEnabled
      : defaultWebSettings.aiContextualSuggestionsEnabled,
  auditRetentionDays: numberInRange(
    value.auditRetentionDays,
    defaultWebSettings.auditRetentionDays,
    webSettingsLimits.auditRetentionDays
  ),
  passwordMinimumLength: isPasswordMinimumLength(value.passwordMinimumLength)
    ? value.passwordMinimumLength
    : defaultWebSettings.passwordMinimumLength,
  defaultLocale: supportedLocaleOr(value.defaultLocale, defaultWebSettings.defaultLocale)
})

export const getWebSettings = () =>
  Promise.resolve().then(() => {
    const stored = readSettingsDocument()
    if (stored !== null) {
      return normalize(stored)
    }

    writeSettingsDocument(defaultWebSettings)
    return { ...defaultWebSettings }
  })

export const saveWebSettings = async (settings: Partial<WebSettings>) => {
  if (Object.hasOwn(settings, 'passwordMinimumLength') && !isPasswordMinimumLength(settings.passwordMinimumLength)) {
    throw new PublicActionError(passwordMinimumLengthError, {
      code: 'validation',
      status: 422,
      messageKey: 'errors.password.minimumLengthRange',
      messageValues: { min: passwordMinimumLengthLimits.min, max: passwordMinimumLengthLimits.max }
    })
  }
  await getWebSettings()
  return updateSettingsDocument<WebSettings>(current => {
    const normalized = normalize({ ...(current as Partial<WebSettings> | null), ...settings })
    return [{ ...normalized }, normalized]
  })
}
