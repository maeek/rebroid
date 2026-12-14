import { notFound, redirect } from 'next/navigation'
import { runSafeAction } from '@/server/actions/safe-action'
import { listVisibleApplications } from '@/server/orchestrator/applications/application-list-query'
import { requireAutomationUser } from '@/server/orchestrator/automations/action-helpers'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { webhookClient } from '@/server/orchestrator/automations/webhook-client'
import { listExternalWorkflowDevices } from '@/server/orchestrator/automations/workflow-device-options'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { hasPermission } from '@/shared/permissions/permissions'
import { resolveRunLaunchAccess } from '@/shared/permissions/workflows'
import { AutomationPageUnavailable } from '../../automations-page/shared/automation-page-unavailable'
import {
  toTriggerApplication,
  toTriggerExternalDevice
} from '../../automations-page/triggers/automation-trigger-resource-options'
import { WebhookEditorPage } from './editor'
import { WebhooksPage } from './page'
import { webhookHref } from './webhook-href'

export async function WebhooksPageEntry({ searchParams }: { searchParams: Promise<{ endpoint?: string | string[] }> }) {
  const { endpoint } = await searchParams
  if (typeof endpoint === 'string' && endpoint) {
    if (endpoint === '.' || endpoint === '..') notFound()
    redirect(webhookHref(endpoint))
  }
  const result = await runSafeAction(
    async () => {
      const user = await requireAutomationUser('automations:manage')
      const [enabled, endpoints] = await Promise.all([
        workflowsEnabled(),
        webhookClient.listSummaries(user.ownerUserId)
      ])
      return { enabled, endpoints }
    },
    { logLabel: 'Load workflow webhooks' }
  )
  if (!result.ok)
    return (
      <AutomationPageUnavailable
        title='Webhooks'
        triggerType='webhooks'
        requestId={result.requestId}
      />
    )
  return <WebhooksPage {...result.data} />
}

async function workflowsEnabled() {
  const manifest = await loadFeatureFlags()
  return isFeatureEffective(manifest, 'feature.workflows')
}

export async function WebhookEditorPageEntry({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const result = await runSafeAction(
    async () => {
      const user = await requireAutomationUser('automations:manage')
      const [enabled, endpoint] = await Promise.all([
        workflowsEnabled(),
        webhookClient.get(user.ownerUserId, id).catch((error: unknown) => {
          if (error instanceof OrchestratorRequestError && error.status === 404) notFound()
          throw error
        })
      ])
      const canRun = enabled && hasPermission(user.permissions, 'automations:run')
      const { canStart, canSwitchProfile } = resolveRunLaunchAccess(user.permissions)
      const [workflows, managed, external, deliveries] = await Promise.all([
        orchestratorAutomationsClient.listOptions(user.ownerUserId),
        canRun ? listVisibleApplications() : [],
        canRun ? listExternalWorkflowDevices(user) : [],
        webhookClient.deliveries(user.ownerUserId, id)
      ])
      return {
        enabled,
        endpoint,
        deliveries,
        workflows,
        canRun,
        canStart,
        canSwitchProfile,
        targets: [
          ...managed.filter(app => app.ownerUserId === user.ownerUserId).map(toTriggerApplication),
          ...external.map(toTriggerExternalDevice)
        ]
      }
    },
    { logLabel: 'Load webhook editor' }
  )
  if (!result.ok) {
    return (
      <AutomationPageUnavailable
        title='Webhook'
        requestId={result.requestId}
      />
    )
  }
  return (
    <WebhookEditorPage
      key={id}
      {...result.data}
    />
  )
}
