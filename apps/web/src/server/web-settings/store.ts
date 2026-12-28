import { supportedLocaleOr } from '@/i18n/locales'
import { PublicActionError } from '@/server/errors/public-action-error'
import {
  readSettingsDocument,
  updateSettingsDocument,
  writeSettingsDocument
} from '@/server/persistence/settings-repository'
import { webSettingsLimits, type WebSettingsResponse } from '@/shared/contracts/ui-settings'
import { defaultWebSettingsResponse } from '@/shared/model/settings/orchestrator-ui-settings'
import {
  isPasswordMinimumLength,
  passwordMinimumLengthError,
  passwordMinimumLengthLimits
} from '@/shared/model/settings/password-minimum-length'
import { isViewerStreamingPreset } from '@/shared/model/settings/viewer-streaming-preset'

type Range = { min: number; max: number; step?: number }

const numberInRange = (value: unknown, fallback: number, { min, max, step = 1 }: Range) => {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return fallback
  const stepped = step === 1 ? Math.trunc(parsed) : Math.round(parsed / step) * step
  return Math.min(max, Math.max(min, stepped))
}

const normalize = (value: Partial<WebSettingsResponse>): WebSettingsResponse => ({
  appListRefreshIntervalSeconds: numberInRange(
    value.appListRefreshIntervalSeconds,
    defaultWebSettingsResponse.appListRefreshIntervalSeconds,
    webSettingsLimits.appListRefreshIntervalSeconds
  ),
  removeDataOnDelete:
    typeof value.removeDataOnDelete === 'boolean'
      ? value.removeDataOnDelete
      : defaultWebSettingsResponse.removeDataOnDelete,
  defaultViewerPreset: isViewerStreamingPreset(value.defaultViewerPreset)
    ? value.defaultViewerPreset
    : defaultWebSettingsResponse.defaultViewerPreset,
  defaultViewerBitrateMbps: numberInRange(
    value.defaultViewerBitrateMbps,
    defaultWebSettingsResponse.defaultViewerBitrateMbps,
    webSettingsLimits.defaultViewerBitrateMbps
  ),
  defaultViewerKeyboardCaptureEnabled:
    typeof value.defaultViewerKeyboardCaptureEnabled === 'boolean'
      ? value.defaultViewerKeyboardCaptureEnabled
      : defaultWebSettingsResponse.defaultViewerKeyboardCaptureEnabled,
  defaultViewerSoundEnabled:
    typeof value.defaultViewerSoundEnabled === 'boolean'
      ? value.defaultViewerSoundEnabled
      : defaultWebSettingsResponse.defaultViewerSoundEnabled,
  aiContextualSuggestionsEnabled:
    typeof value.aiContextualSuggestionsEnabled === 'boolean'
      ? value.aiContextualSuggestionsEnabled
      : defaultWebSettingsResponse.aiContextualSuggestionsEnabled,
  auditRetentionDays: numberInRange(
    value.auditRetentionDays,
    defaultWebSettingsResponse.auditRetentionDays,
    webSettingsLimits.auditRetentionDays
  ),
  passwordMinimumLength: isPasswordMinimumLength(value.passwordMinimumLength)
    ? value.passwordMinimumLength
    : defaultWebSettingsResponse.passwordMinimumLength,
  defaultLocale: supportedLocaleOr(value.defaultLocale, defaultWebSettingsResponse.defaultLocale)
})

export const getWebSettings = () =>
  Promise.resolve().then(() => {
    const stored = readSettingsDocument()
    if (stored !== null) {
      return normalize(stored)
    }

    writeSettingsDocument(defaultWebSettingsResponse)
    return { ...defaultWebSettingsResponse }
  })

export const saveWebSettings = async (settings: Partial<WebSettingsResponse>) => {
  if (Object.hasOwn(settings, 'passwordMinimumLength') && !isPasswordMinimumLength(settings.passwordMinimumLength)) {
    throw new PublicActionError(passwordMinimumLengthError, {
      code: 'validation',
      status: 422,
      messageKey: 'errors.password.minimumLengthRange',
      messageValues: { min: passwordMinimumLengthLimits.min, max: passwordMinimumLengthLimits.max }
    })
  }
  await getWebSettings()
  return updateSettingsDocument<WebSettingsResponse>(current => {
    const normalized = normalize({ ...(current as Partial<WebSettingsResponse> | null), ...settings })
    return [{ ...normalized }, normalized]
  })
}
