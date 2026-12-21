import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

export type FeatureFlagState = OrchestratorApiSchemas['FeatureFlagStateDto']
export type FeatureFlagManifest = OrchestratorApiSchemas['FeatureFlagManifestDto']
export type UpdateFeatureFlags = OrchestratorApiSchemas['UpdateFeatureFlagsDto']
export type FeatureFlagKey = FeatureFlagState['key']
export type FeatureSupport = OrchestratorApiSchemas['FeatureSupportDto']
export type FeatureFlagChange = UpdateFeatureFlags['changes'][number]
export type FeatureDisableImpact = OrchestratorApiSchemas['FeatureDisableImpactDto']
export type FeatureShutdownImpact = OrchestratorApiSchemas['FeatureShutdownImpactDto']
export type UsageSetup = OrchestratorApiSchemas['UsageSetupDto']
export type UsageSetupOption = OrchestratorApiSchemas['UsageSetupOptionDto']
export type UsageSetupOptionId = UsageSetupOption['id']
export type ApplyUsageSetup = OrchestratorApiSchemas['ApplyUsageSetupDto']
