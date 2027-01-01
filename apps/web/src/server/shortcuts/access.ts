import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { requireAutomationUser } from '@/server/orchestrator/automations/action-helpers'
import { tokenMayUseKind } from '@/server/orchestrator/automations/target-permissions'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { hasPermission } from '@/shared/permissions/permissions'
import { mayUseTargetKind } from '@/shared/permissions/workflows'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'
import type { WorkflowShortcut } from '@/shared/contracts/workflow-shortcut'
import type { WorkflowTargetKind } from '@rebroid/core/automation/target-capabilities'

export async function shortcutUser() {
  const user = await requireAutomationUser('automations:run', 'api')
  const manifest = await loadFeatureFlags()
  if (!manifest)
    throw new PublicActionError('Could not check workflow availability. Try again.', {
      code: 'upstream_unavailable',
      status: 503
    })
  if (!isFeatureEffective(manifest, 'feature.workflows'))
    throw new PublicActionError('Workflows are unavailable.', { code: 'not_found', status: 404 })
  return { ...user, ...shortcutAccess(user, manifest) }
}

function shortcutAccess(
  user: Awaited<ReturnType<typeof getCurrentUserContext>>,
  manifest: Awaited<ReturnType<typeof loadFeatureFlags>>
) {
  const externalAllowed =
    isFeatureEffective(manifest, 'feature.external-devices') && hasPermission(user.permissions, 'devices:use-external')
  const workflowsEnabled = isFeatureEffective(manifest, 'feature.workflows')
  const reaches = (kind: Exclude<WorkflowTargetKind, 'device'>, feature: FeatureFlagKey) =>
    isFeatureEffective(manifest, feature) && mayUseTargetKind(user, kind) && tokenMayUseKind(user, kind)
  /** The kinds of machine whose workflow shortcuts the account gets to see. The others are kept. */
  const shortcutKinds: Record<WorkflowShortcut['target']['kind'], boolean> = {
    managed: true,
    external: externalAllowed,
    'virtual-machine': reaches('virtual-machine', 'feature.virtual-machines'),
    'container-workspace': reaches('container-workspace', 'feature.container-workspaces'),
    container: reaches('container', 'feature.docker'),
    none: true
  }
  return {
    externalAllowed,
    shortcutKinds,
    canRunWorkflows: workflowsEnabled && hasPermission(user.permissions, 'automations:run')
  }
}

/** The signed-in account, also one that may not run workflows. */
export async function personalShortcutUser() {
  const [user, manifest] = await Promise.all([getCurrentUserContext('api'), loadFeatureFlags()])
  return { ...user, ...shortcutAccess(user, manifest) }
}
