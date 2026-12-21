import { z } from 'zod'
import { contractObject, jsonObject } from '../response-schema'
import type {
  AutomationAiModelCatalogProvider,
  AutomationAiProvider,
  AutomationAiProviderHealth,
  AutomationAiProviderModel,
  AutomationAiProviderModelDownload,
  AutomationAiProviderRemoteModel
} from '@/shared/contracts/ai-provider'
import type {
  FeatureDisableImpact,
  FeatureFlagManifest,
  FeatureFlagState,
  FeatureShutdownImpact,
  FeatureSupport,
  UsageSetup,
  UsageSetupOption
} from '@/shared/contracts/feature-flags'
import type { OrchestratorSettingsResponse } from '@/shared/contracts/ui-settings'

const featureKeySchema = z.enum([
  'feature.docker',
  'feature.android',
  'feature.ocr',
  'feature.firewall',
  'feature.egress-gateways',
  'feature.image-builder',
  'feature.display-virtual',
  'feature.ai',
  'feature.workflows',
  'feature.resource-quota',
  'feature.external-devices',
  'feature.display-webrtc',
  'feature.virtual-machines'
])
const aiProviderKindSchema = z.enum(['openai', 'openai-compatible', 'ollama'])
const aiProviderProtocolSchema = z.enum(['openai-chat-completions', 'ollama-native-chat'])
const aiServerFlavorSchema = z.enum(['auto', 'openai', 'llama-cpp', 'lemonade', 'ollama'])
const aiModelRolesSchema = z.array(z.enum(['controller', 'planner', 'vision']))

const featureSupportSchema = contractObject<FeatureSupport>()({
  status: z.enum(['available', 'not_configured', 'missing', 'unreachable']),
  message: z.string()
})

const featureFlagStateSchema = contractObject<FeatureFlagState>()({
  key: featureKeySchema,
  owner: z.enum([
    'automations',
    'network-policy',
    'container-images',
    'display',
    'android-apps',
    'virtual-machines',
    'docker'
  ]),
  revision: z.number(),
  description: z.string(),
  control: z.enum(['runtime', 'deployment']),
  mutable: z.boolean(),
  enabled: z.boolean(),
  supported: z.boolean(),
  support: featureSupportSchema,
  effective: z.boolean(),
  syncStatus: z.enum(['applied', 'pending', 'restart_required', 'failed']),
  syncErrorCode: z.string().nullable(),
  disablePolicy: z.enum(['block_new', 'drain_active', 'stop_active', 'restart_required']),
  lifecycle: z.enum(['permanent', 'rollout']),
  removalCondition: z.string().nullable(),
  dependencies: z.array(featureKeySchema),
  conflicts: z.array(featureKeySchema)
})

export const orchestratorSettingsSchema = contractObject<OrchestratorSettingsResponse>()({
  androidRendering: jsonObject,
  androidContainerSecurity: jsonObject,
  defaultContainerImage: z.string(),
  dockerImageRegistry: z.string().nullable().optional(),
  defaultScrcpyTransport: z.enum(['webrtc', 'websocket']),
  defaultInactivityTimeoutSeconds: z.number(),
  removeRuntimeOnStop: z.boolean(),
  maxApkUploadSizeMb: z.number(),
  services: jsonObject
})

export const featureFlagManifestSchema = contractObject<FeatureFlagManifest>()({
  revision: z.number(),
  features: z.array(featureFlagStateSchema)
})

const featureShutdownImpactSchema = contractObject<FeatureShutdownImpact>()({
  feature: featureKeySchema,
  items: z.array(z.object({ kind: z.enum(['managed-device', 'external-device']), count: z.number() }))
})

export const featureDisableImpactSchema = contractObject<FeatureDisableImpact>()({
  revision: z.number(),
  features: z.array(featureKeySchema),
  impacts: z.array(featureShutdownImpactSchema)
})

const usageSetupOptionIdSchema = z.enum(['android', 'docker', 'virtual-machines'])

const usageSetupOptionSchema = contractObject<UsageSetupOption>()({
  id: usageSetupOptionIdSchema,
  flags: z.array(featureKeySchema),
  support: featureSupportSchema,
  selectable: z.boolean(),
  selected: z.boolean(),
  requires: z.array(usageSetupOptionIdSchema)
})

export const usageSetupSchema = contractObject<UsageSetup>()({
  status: z.enum(['pending', 'done']),
  revision: z.number(),
  completedAt: z.string().nullable(),
  completedBy: z.string().nullable(),
  options: z.array(usageSetupOptionSchema)
})

export const aiProviderModelSchema = contractObject<AutomationAiProviderModel>()({
  id: z.string(),
  label: z.string(),
  roles: aiModelRolesSchema.optional(),
  settings: jsonObject,
  capabilities: jsonObject.optional(),
  enabled: z.boolean(),
  defaultFor: aiModelRolesSchema.optional()
})

export const aiProviderSchema = contractObject<AutomationAiProvider>()({
  id: z.string(),
  label: z.string(),
  kind: aiProviderKindSchema,
  protocol: aiProviderProtocolSchema.optional(),
  serverFlavor: aiServerFlavorSchema.optional(),
  baseUrl: z.string(),
  apiKey: z.string().nullable().optional(),
  models: z.array(aiProviderModelSchema),
  enabled: z.boolean(),
  billingIssue: jsonObject.optional()
})

export const aiProviderHealthSchema = contractObject<AutomationAiProviderHealth>()({
  providerId: z.string(),
  modelId: z.string().optional(),
  status: z.enum(['ok', 'error', 'disabled']),
  message: z.string(),
  checkedAt: z.string(),
  serverFlavor: aiServerFlavorSchema.optional()
})

export const aiProviderRemoteModelSchema = contractObject<AutomationAiProviderRemoteModel>()({
  id: z.string(),
  label: z.string(),
  family: z.string().optional(),
  parameterSize: z.string().optional(),
  quantizationLevel: z.string().optional(),
  capabilities: jsonObject.optional()
})

export const aiProviderModelDownloadSchema = contractObject<AutomationAiProviderModelDownload>()({
  id: z.string(),
  providerId: z.string(),
  modelId: z.string(),
  label: z.string().optional(),
  status: z.enum(['queued', 'running', 'completed', 'failed']),
  message: z.string(),
  total: z.number().nullable().optional(),
  completed: z.number().nullable().optional(),
  percent: z.number().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  finishedAt: z.string().nullable().optional()
})

export const aiModelCatalogProviderSchema = contractObject<AutomationAiModelCatalogProvider>()({
  id: z.string(),
  label: z.string(),
  kind: aiProviderKindSchema,
  protocol: aiProviderProtocolSchema.optional(),
  serverFlavor: aiServerFlavorSchema.optional(),
  models: z.array(aiProviderModelSchema)
})
