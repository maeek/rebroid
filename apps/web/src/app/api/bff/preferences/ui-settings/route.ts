import { z } from 'zod'
import { requireAdmin } from '@/server/auth/authorization'
import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput, readRouteJson } from '@/server/http/route-input'
import { getServerOrchestratorUiSettings } from '@/server/orchestrator/get-server-ui-settings'
import {
  resetGeneralUiSettings,
  resetRuntimeUiSettings,
  saveAiUiSettings,
  saveGeneralUiSettings,
  saveRuntimeUiSettings
} from '@/server/preferences/ui-settings-service'
import {
  androidContainerSecuritySettingsSchema,
  androidRenderingSettingsSchema
} from '@/shared/contracts/android-rendering-settings'
import { firewallServiceSettingsSchema } from '@/shared/contracts/firewall-service-settings'
import { ocrServiceSettingsSchema } from '@/shared/contracts/ocr-service-settings'
import { defaultImageReferenceSchema, runtimeSettingsSchema, webSettingsSchema } from '@/shared/contracts/ui-settings'

const generalSettingsSchema = webSettingsSchema
  .pick({
    appListRefreshIntervalSeconds: true,
    defaultViewerPreset: true,
    defaultViewerBitrateMbps: true,
    defaultViewerKeyboardCaptureEnabled: true,
    defaultViewerSoundEnabled: true
  })
  .extend({
    // The web store pins these three to fixed values; clients still send them.
    defaultViewerMaxFps: z.number().int().min(1).max(120),
    defaultViewerMaxSize: z.number().int().min(0).max(4096),
    defaultViewerIFrameInterval: z.number().int().min(1).max(30)
  })

const runtimeUpdateSchema = z
  .object({
    androidRendering: androidRenderingSettingsSchema,
    androidContainerSecurity: androidContainerSecuritySettingsSchema,
    defaultContainerImage: defaultImageReferenceSchema,
    dockerImageRegistry: z.string().trim().min(1).max(2048).nullable(),
    ...runtimeSettingsSchema.shape,
    removeDataOnDelete: z.boolean().optional(),
    services: z
      .object({
        ocr: ocrServiceSettingsSchema,
        firewall: firewallServiceSettingsSchema
      })
      .partial()
      .refine(services => Object.keys(services).length > 0, 'At least one service is required.')
  })
  .partial()
  .refine(settings => Object.keys(settings).length > 0, 'At least one runtime setting is required.')

const updateSchema = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('save-general'), settings: generalSettingsSchema }),
  z.object({ operation: z.literal('reset-general') }),
  z.object({ operation: z.literal('save-ai'), settings: z.object({ aiContextualSuggestionsEnabled: z.boolean() }) }),
  z.object({ operation: z.literal('save-runtime'), settings: runtimeUpdateSchema }),
  z.object({ operation: z.literal('reset-runtime') })
])

export const GET = () => runRouteHandler(() => getServerOrchestratorUiSettings('api'))

export const POST = (request: Request) =>
  runRouteHandler(async () => {
    await requireAdmin('api')
    const input = parseRouteInput(
      updateSchema,
      await readRouteJson(request),
      'Review the supplied settings and try again.'
    )
    if (input.operation === 'save-general') return saveGeneralUiSettings(input.settings)
    if (input.operation === 'reset-general') return resetGeneralUiSettings()
    if (input.operation === 'save-ai') return saveAiUiSettings(input.settings)
    if (input.operation === 'save-runtime') return saveRuntimeUiSettings(input.settings)
    return resetRuntimeUiSettings()
  })
