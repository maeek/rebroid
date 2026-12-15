import { z } from 'zod'
import { locales, type Locale } from '@/i18n/locales'
import { passwordMinimumLengthLimits } from '@/shared/model/settings/password-minimum-length'
import { viewerStreamingPresets, type ViewerStreamingPreset } from '@/shared/model/settings/viewer-streaming-preset'
import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

export const defaultImageReferenceSchema = z
  .string()
  .trim()
  .min(3)
  .max(512)
  .regex(/^[\w./:@[\]-]+$/)
  .refine(reference => !reference.includes('//'))

export type OrchestratorSettingsResponse = OrchestratorApiSchemas['OrchestratorSettingsDto']

export interface WebSettingsResponse {
  appListRefreshIntervalSeconds: number
  removeDataOnDelete: boolean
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
  defaultLocale: Locale
}

/** Bounds of the settings the web service stores. */
export const webSettingsLimits = {
  appListRefreshIntervalSeconds: { min: 2, max: 120 },
  defaultViewerBitrateMbps: { min: 1, max: 32, step: 0.5 },
  auditRetentionDays: { min: 1, max: 3650 }
} as const

/** Bounds of the runtime settings the orchestrator stores; they mirror its OrchestratorSettingsDto. */
export const runtimeSettingsLimits = {
  /** -1 keeps devices running until someone stops them. */
  defaultInactivityTimeoutSeconds: { min: -1, max: 86_400 },
  maxApkUploadSizeMb: { min: 1, max: 512 }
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

export const runtimeSettingsSchema = z.object({
  defaultInactivityTimeoutSeconds: intInRange(runtimeSettingsLimits.defaultInactivityTimeoutSeconds),
  maxApkUploadSizeMb: intInRange(runtimeSettingsLimits.maxApkUploadSizeMb),
  removeRuntimeOnStop: z.boolean()
})
