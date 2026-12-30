import { administratorOnlyTargets, type WorkflowTargetKind } from '@rebroid/core/automation/target-capabilities'
import { hasPermission, type PermissionId, type PermissionMap } from './permissions'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'

type IsFeatureEnabled = (key: FeatureFlagKey) => boolean

/** What decides which kinds of target an account may use. An administrator is more than its permissions. */
export interface WorkflowAccount {
  permissions: PermissionMap
  isPlatformAdmin: boolean
}

/** What a workflow on this kind of target needs, whatever its steps do. */
export const targetPermissions: Readonly<Record<WorkflowTargetKind, readonly PermissionId[]>> = {
  device: [],
  'virtual-machine': ['virtual-machines:view'],
  'container-workspace': ['container-workspaces:view'],
  container: []
}

export const mayUseTargetKind = ({ permissions, isPlatformAdmin }: WorkflowAccount, kind: WorkflowTargetKind) =>
  (isPlatformAdmin || !administratorOnlyTargets.includes(kind)) &&
  targetPermissions[kind].every(permission => hasPermission(permissions, permission))

/** Active runs, step trials and their traces need both running and managing workflows. */
export const canInspectWorkflowRuns = (permissions: PermissionMap) =>
  hasPermission(permissions, 'automations:run') && hasPermission(permissions, 'automations:manage')

/** The full trace of a run, beyond its outcome, is for people who manage workflows. */
export const canViewFullWorkflowTrace = (permissions: PermissionMap) => hasPermission(permissions, 'automations:manage')

/** The AI agent tool of a device. The agent sees the device through screenshots. */
export const canRunAiAgent = (permissions: PermissionMap, isFeatureEnabled: IsFeatureEnabled) =>
  isFeatureEnabled('feature.ai') &&
  hasPermission(permissions, 'automations:run') &&
  hasPermission(permissions, 'automations:run-ai') &&
  hasPermission(permissions, 'applications:capture-screenshot')

/** Saving an AI agent run as a workflow. */
export const canSaveAgentWorkflow = (permissions: PermissionMap, isFeatureEnabled: IsFeatureEnabled) =>
  isFeatureEnabled('feature.workflows') && hasPermission(permissions, 'automations:manage')

/** What a person launching a run may choose about the device it runs on. */
export const resolveRunLaunchAccess = (permissions: PermissionMap) => ({
  canStart: hasPermission(permissions, 'applications:start'),
  canSwitchProfile: hasPermission(permissions, 'applications:switch-profile'),
  canDeleteProfiles: hasPermission(permissions, 'applications:delete')
})

/** An AI assistant needs an API token of the account, and its steps are runs. */
export const mayConnectAssistants = (permissions: PermissionMap) =>
  hasPermission(permissions, 'api-tokens:manage') && hasPermission(permissions, 'automations:run')
