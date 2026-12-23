import { featureFlagKeys } from '@rebroid/core/capabilities/index'
import { createAiProviderModelSchema, createAiProviderSchema } from '@rebroid/core/contracts/ai-providers'
import { applyUsageSetupSchema } from '@rebroid/core/contracts/feature-flags'
import 'server-only'
import { z } from 'zod'
import { actionId } from '@/server/actions/validated-action'
import type { AutomationAiProvider, AutomationAiProviderModel } from '@/shared/contracts/ai-provider'

export const featureKeyInput = z.enum(featureFlagKeys)

/** The server adds who completed the setup. */
export const usageSetupInput = applyUsageSetupSchema.omit({ completedBy: true })

const { settings: modelSettings, capabilities: modelCapabilities } = createAiProviderModelSchema.shape

// Provider and model objects are edited copies of what the orchestrator returned, so read-only fields such as
// billingIssue are dropped rather than rejected.
export const aiProviderModelInput = z
  .object({
    ...createAiProviderModelSchema.shape,
    settings: z.object(modelSettings.shape),
    capabilities: z.object(modelCapabilities.unwrap().shape).optional()
  })
  .required({ roles: true, defaultFor: true }) satisfies z.ZodType<AutomationAiProviderModel>

export const aiProviderInput = z
  .object({
    ...createAiProviderSchema.shape,
    models: z.array(aiProviderModelInput).max(500)
  })
  .required({ protocol: true, serverFlavor: true }) satisfies z.ZodType<AutomationAiProvider>

export const providerTarget = z.object({ providerId: actionId })
