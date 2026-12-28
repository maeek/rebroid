import { z } from 'zod'
import { locales } from '@/i18n/locales'
import { passwordMinimumLengthLimits } from '@/shared/model/settings/password-minimum-length'
import { viewerStreamingPresets } from '@/shared/model/settings/viewer-streaming-preset'
import type { OrchestratorSettings } from '@rebroid/core/contracts/orchestrator-settings'

export type OrchestratorSettingsResponse = OrchestratorSettings

/** Bounds of the settings the web service stores. */
export const webSettingsLimits = {
  appListRefreshIntervalSeconds: { min: 2, max: 120 },
  defaultViewerBitrateMbps: { min: 1, max: 32, step: 0.5 },
  auditRetentionDays: { min: 1, max: 3650 }
} as const

const intInRange = ({ min, max }: { min: number; max: number }) => z.int().min(min).max(max)

export const webSettingsSchema = z.object({
  appListRefreshIntervalSeconds: intInRange(webSettingsLimits.appListRefreshIntervalSeconds),
  removeDataOnDelete: z.boolean(),
  defaultViewerPreset: z.enum(viewerStreamingPresets),
  defaultViewerBitrateMbps: z
    .number()
    .multipleOf(webSettingsLimits.defaultViewerBitrateMbps.step)
    .min(webSettingsLimits.defaultViewerBitrateMbps.min)
    .max(webSettingsLimits.defaultViewerBitrateMbps.max),
  defaultViewerKeyboardCaptureEnabled: z.boolean(),
  defaultViewerSoundEnabled: z.boolean(),
  aiContextualSuggestionsEnabled: z.boolean(),
  auditRetentionDays: intInRange(webSettingsLimits.auditRetentionDays),
  passwordMinimumLength: intInRange(passwordMinimumLengthLimits),
  defaultLocale: z.enum(locales)
})

export type WebSettingsResponse = z.output<typeof webSettingsSchema>
