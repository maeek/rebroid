import 'server-only'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { orchestratorAppCatalogClient } from '@/server/orchestrator/applications/catalog-client'
import { listActiveWorkflowRuns } from '@/server/orchestrator/automations/active-workflow-runs-query'
import { loadFeatureFlags, readWhileOn } from '@/server/orchestrator/features'
import { isAppInProgress } from '@/shared/model/applications/app-gallery-status'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { hasPermission } from '@/shared/permissions/permissions'
import { canInspectWorkflowRuns } from '@/shared/permissions/workflows'
import type { PlatformOperationsSnapshot } from '@/shared/contracts/platform-operations'

const overviewItemLimit = 3

export const getPlatformOperations = async (): Promise<PlatformOperationsSnapshot> => {
  const admin = await requireActingAdmin('api')
  const [manifest, apps, runs] = await Promise.all([
    loadFeatureFlags(),
    readWhileOn('feature.android', () => orchestratorAppCatalogClient.listApplicationGallery(), []),
    canInspectWorkflowRuns(admin.effectivePermissions) ? listActiveWorkflowRuns(admin.id) : null
  ])
  return {
    collectedAt: new Date().toISOString(),
    failedCount: apps.filter(app => app.status === 'error').length,
    pendingCount: apps.filter(app => isAppInProgress(app.status, app.lifecycleStage)).length,
    runningCount: apps.filter(app => app.status === 'running').length,
    deviceCount: apps.length,
    activeRunCount: runs?.length ?? null,
    activeRuns: (runs ?? []).slice(0, overviewItemLimit).map(run => ({
      id: run.id,
      name: run.workflowName ?? 'Workflow run',
      impact: run.status === 'queued' ? 'Queued' : 'Running',
      href: workflowTraceHref(run.automationId, run.id)
    })),
    workflowCatalogAvailable:
      hasPermission(admin.effectivePermissions, 'automations:manage') &&
      isFeatureEffective(manifest, 'feature.workflows')
  }
}
