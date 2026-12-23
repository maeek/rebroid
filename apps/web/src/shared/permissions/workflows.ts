import { hasPermission, type PermissionId, type PermissionMap } from './permissions'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'
import type { WorkflowTargetKind } from '@rebroid/core/automation/target-capabilities'

type IsFeatureEnabled = (key: FeatureFlagKey) => boolean

/** What a workflow on this kind of target needs, whatever its steps do. */
export const workflowTargetPermissions: Readonly<Record<WorkflowTargetKind, readonly PermissionId[]>> = {
  device: [],
  'virtual-machine': ['virtual-machines:view']
}

/** Active runs, step trials and their traces need both running and managing workflows. */
export const canInspectWorkflowRuns = (permissions: PermissionMap) =>
  hasPermission(permissions, 'automations:run') && hasPermission(permissions, 'automations:manage')

/** The full trace of a run, beyond its outcome, is for people who manage workflows. */
export const canViewFullWorkflowTrace = (permissions: PermissionMap) => hasPermission(permissions, 'automations:manage')

/** The AI agent tool on a managed device. */
export const canRunAiAgent = (permissions: PermissionMap, isFeatureEnabled: IsFeatureEnabled) =>
  isFeatureEnabled('feature.ai') &&
  hasPermission(permissions, 'automations:run') &&
  hasPermission(permissions, 'automations:run-ai')

/** Saving an AI agent run as a workflow. */
export const canSaveAgentWorkflow = (permissions: PermissionMap, isFeatureEnabled: IsFeatureEnabled) =>
  isFeatureEnabled('feature.workflows') && hasPermission(permissions, 'automations:manage')

/** What a person launching a run may choose about the device it runs on. */
export const resolveRunLaunchAccess = (permissions: PermissionMap) => ({
  canStart: hasPermission(permissions, 'applications:start'),
  canSwitchProfile: hasPermission(permissions, 'applications:switch-profile'),
  canDeleteProfiles: hasPermission(permissions, 'applications:delete')
})
