import 'server-only'
import { z } from 'zod'
import { actionId } from '@/server/actions/validated-action'
import type { AutomationAiProvider, AutomationAiProviderModel } from '@/shared/contracts/ai-provider'
import type {
  FeatureFlagChange,
  FeatureFlagKey,
  UpdateFeatureFlags,
  UsageSetupOptionId
} from '@/shared/contracts/feature-flags'

// Typed as a record so that adding a feature to the contract fails to compile until it is listed here.
const featureFlagKeyNames: Record<FeatureFlagKey, true> = {
  'feature.docker': true,
  'feature.android': true,
  'feature.ocr': true,
  'feature.firewall': true,
  'feature.egress-gateways': true,
  'feature.image-builder': true,
  'feature.display-virtual': true,
  'feature.ai': true,
  'feature.workflows': true,
  'feature.resource-quota': true,
  'feature.external-devices': true,
  'feature.display-webrtc': true,
  'feature.virtual-machines': true
}
const featureFlagKey = z.enum(Object.keys(featureFlagKeyNames) as [FeatureFlagKey, ...FeatureFlagKey[]])

const featureFlagChanges = z
  .array(z.strictObject({ key: featureFlagKey, enabled: z.boolean() }))
  .min(1)
  .max(Object.keys(featureFlagKeyNames).length)

export const featureFlagsInput = z.strictObject({
  revision: z.int().min(0).max(Number.MAX_SAFE_INTEGER),
  changes: featureFlagChanges
}) satisfies z.ZodType<UpdateFeatureFlags>

export const featureImpactInput = featureFlagChanges satisfies z.ZodType<FeatureFlagChange[]>

export const featureKeyInput = featureFlagKey

const usageSetupOptionIdNames: Record<UsageSetupOptionId, true> = {
  android: true,
  docker: true,
  'virtual-machines': true
}

export const usageSetupInput = z.strictObject({
  revision: z.int().min(0).max(Number.MAX_SAFE_INTEGER),
  selection: z
    .array(z.enum(Object.keys(usageSetupOptionIdNames) as [UsageSetupOptionId, ...UsageSetupOptionId[]]))
    .max(Object.keys(usageSetupOptionIdNames).length)
})

export const aiModelRole = z.enum(['controller', 'planner', 'vision'])
const modelRoles = z.array(aiModelRole).max(3)
const optionalNumber = z.number().nullable().optional()

// Provider and model objects are edited copies of what the orchestrator returned, so read-only fields such as
// billingIssue are dropped rather than rejected.
export const aiProviderModelInput = z.object({
  id: z.string().min(1).max(120),
  label: z.string().min(1).max(160),
  roles: modelRoles,
  settings: z.object({
    systemPrompt: z.string().max(8000).nullable().optional(),
    temperature: optionalNumber,
    topP: optionalNumber,
    topK: optionalNumber,
    numCtx: optionalNumber,
    repeatPenalty: optionalNumber,
    seed: optionalNumber,
    keepAlive: z.string().max(80).nullable().optional(),
    thinkingMode: z.enum(['disabled', 'bounded', 'provider-default']).nullable().optional(),
    reasoningBudgetTokens: optionalNumber
  }),
  capabilities: z
    .object({
      streaming: z.boolean().optional(),
      structuredOutput: z.boolean().optional(),
      tools: z.boolean().optional(),
      vision: z.boolean().optional(),
      reasoning: z.boolean().optional()
    })
    .optional(),
  enabled: z.boolean(),
  defaultFor: modelRoles
}) satisfies z.ZodType<AutomationAiProviderModel>

export const aiProviderInput = z.object({
  id: z.string().min(1).max(80),
  label: z.string().min(1).max(160),
  kind: z.enum(['openai', 'openai-compatible', 'ollama']),
  protocol: z.enum(['openai-chat-completions', 'ollama-native-chat']),
  serverFlavor: z.enum(['auto', 'openai', 'llama-cpp', 'lemonade', 'ollama']),
  baseUrl: z.string().min(1).max(500),
  apiKey: z.string().max(2000).nullable().optional(),
  models: z.array(aiProviderModelInput).max(500),
  enabled: z.boolean()
}) satisfies z.ZodType<AutomationAiProvider>

export const providerTarget = z.object({ providerId: actionId })
