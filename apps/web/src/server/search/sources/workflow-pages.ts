import { getTranslations } from 'next-intl/server'
import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { assertAutomationPermission } from '@/server/orchestrator/automations/action-helpers'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { searchWorkflowRunHistory } from '@/server/orchestrator/automations/run-history-search'
import { listWorkflowMachines } from '@/server/orchestrator/automations/workflow-device-options'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { historyQueryFromSearchParams, workflowGridQueryFromSearchParams } from '@/shared/model/workflow-grid-query'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { workflowMachineLookup } from '@/shared/model/workflows/workflow-machine'
import { pagePath, withHash } from '@/shared/navigation/path'
import type { PageSearchSource } from '../source'

export const workflowPagesSource: PageSearchSource = {
  // No page stands at `/automations` itself, so `pagePath` does not know it.
  matches: pathname => pathname.startsWith('/automations/'),
  read: async (user, pathname, params) => {
    assertAutomationPermission(user, 'automations:manage')
    const flags = await loadFeatureFlags()
    if (!flags)
      throw new PublicActionError('Workflow search is unavailable.', { code: 'upstream_unavailable', status: 503 })
    if (!isFeatureEffective(flags, 'feature.workflows'))
      throw new PublicActionError('Feature unavailable.', { code: 'not_found', status: 404 })
    const t = await getTranslations('shell.search.server')
    if (pathname === pagePath('/automations/workflows')) {
      const { items } = await orchestratorAutomationsClient.listGrid(
        user.ownerUserId,
        workflowGridQueryFromSearchParams(params)
      )
      return items.map(workflow => ({
        area: 'Workflows',
        title: workflow.name,
        detail: workflow.description || t('workflowDetail'),
        href: pagePath('/automations/workflows/[id]', { id: workflow.id })
      }))
    }
    if (pathname === pagePath('/automations/schedules')) {
      const { items } = await orchestratorAutomationsClient.listTriggersGrid(user.ownerUserId, {
        ...workflowGridQueryFromSearchParams(params),
        enabled: params.enabled === 'true' || params.enabled === 'false' ? params.enabled : undefined
      })
      return items.map(schedule => ({
        area: 'Schedules',
        title: schedule.name,
        detail: schedule.description || t('scheduleDetail'),
        href: withHash(
          pagePath('/automations/workflows/[id]', { id: schedule.automationId }),
          `schedule-${schedule.id}`
        )
      }))
    }
    const workflowId = /^\/automations\/workflows\/([^/]+)\/runs$/.exec(pathname)?.[1]
    const targets = await listWorkflowMachines(user)
    const { items } = await searchWorkflowRunHistory(user, workflowId, historyQueryFromSearchParams(params), targets)
    const { nameOf } = workflowMachineLookup(targets)
    return items.map(run => ({
      area: 'Runs',
      title: `Run ${run.id}`,
      detail: `${nameOf(run)} · ${run.status}`,
      href: workflowTraceHref(run.automationId, run.id)
    }))
  }
}
