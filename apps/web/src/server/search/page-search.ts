import { getTranslations } from 'next-intl/server'
import 'server-only'
import { assertPlatformAdmin } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { assertAutomationPermission } from '@/server/orchestrator/automations/action-helpers'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { searchWorkflowRunHistory } from '@/server/orchestrator/automations/run-history-search'
import { listWorkflowMachines } from '@/server/orchestrator/automations/workflow-device-options'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { listPlatformContainersGridAction } from '@/server/orchestrator/platform/container-actions'
import { listPlatformImagesGridAction } from '@/server/orchestrator/platform/image-actions'
import { listPlatformNetworksGridAction } from '@/server/orchestrator/platform/network-actions'
import { readPlatformVolumesGrid } from '@/server/orchestrator/platform/volume-reads'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { platformGridQueryFromSearchParams } from '@/shared/model/platform/platform-grid-search'
import { imageDisplayName } from '@/shared/model/runtime-image/image-display-name'
import { historyQueryFromSearchParams, workflowGridQueryFromSearchParams } from '@/shared/model/workflow-grid-query'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { workflowMachineLookup } from '@/shared/model/workflows/workflow-machine'
import { hasSearchableList } from '@/shared/navigation/navigation'
import { pagePath, withHash } from '@/shared/navigation/path'
import type { getCurrentUserContext } from '@/server/orchestrator/current-user'
import type { WorkspacePageSearchQuery, WorkspaceSearchItem } from '@/shared/contracts/workspace-search'

const resultLimit = 8
type PageParams = Record<string, string>
type User = Awaited<ReturnType<typeof getCurrentUserContext>>

async function runtimeItems(path: string, params: PageParams, user: User): Promise<WorkspaceSearchItem[]> {
  assertPlatformAdmin(user)
  const query = platformGridQueryFromSearchParams(params)
  if (path === pagePath('/admin/docker/containers')) {
    const { items } = await listPlatformContainersGridAction(query)
    return items.slice(0, resultLimit).map(container => ({
      area: 'Containers',
      title: container.names[0] ?? container.shortId,
      detail: container.image,
      href: pagePath('/admin/docker/containers/[id]', { id: container.id })
    }))
  }
  if (path === pagePath('/admin/docker/images')) {
    const { items } = await listPlatformImagesGridAction(query)
    return items.slice(0, resultLimit).map(image => ({
      area: 'Images',
      title: imageDisplayName(image),
      detail: image.shortId,
      href: pagePath('/admin/docker/images/[id]', { id: image.id })
    }))
  }
  if (path === pagePath('/admin/docker/volumes')) {
    const { items } = await readPlatformVolumesGrid(query)
    return items.slice(0, resultLimit).map(volume => ({
      area: 'Volumes',
      title: volume.name,
      detail: volume.applicationName ?? volume.driver,
      href: pagePath('/admin/docker/volumes/[name]', { name: volume.name })
    }))
  }
  const { items } = await listPlatformNetworksGridAction(query)
  return items.slice(0, resultLimit).map(network => ({
    area: 'Networks',
    title: network.name,
    detail: network.driver,
    href: pagePath('/admin/docker/networks/[id]', { id: network.id })
  }))
}

async function workflowItems(path: string, params: PageParams, user: User): Promise<WorkspaceSearchItem[]> {
  assertAutomationPermission(user, 'automations:manage')
  const flags = await loadFeatureFlags()
  if (!flags)
    throw new PublicActionError('Workflow search is unavailable.', { code: 'upstream_unavailable', status: 503 })
  if (!isFeatureEffective(flags, 'feature.workflows'))
    throw new PublicActionError('Feature unavailable.', { code: 'not_found', status: 404 })
  const t = await getTranslations('shell.search.server')
  if (path === pagePath('/automations/workflows')) {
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
  if (path === pagePath('/automations/schedules')) {
    const { items } = await orchestratorAutomationsClient.listTriggersGrid(user.ownerUserId, {
      ...workflowGridQueryFromSearchParams(params),
      enabled: params.enabled === 'true' || params.enabled === 'false' ? params.enabled : undefined
    })
    return items.map(schedule => ({
      area: 'Schedules',
      title: schedule.name,
      detail: schedule.description || t('scheduleDetail'),
      href: withHash(pagePath('/automations/workflows/[id]', { id: schedule.automationId }), `schedule-${schedule.id}`)
    }))
  }
  const workflowId = /^\/automations\/workflows\/([^/]+)\/runs$/.exec(path)?.[1]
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

/** Searches the list on the current page, with that page's filters, for the workspace search menu. */
export async function searchWorkspacePage(user: User, { pathname, params, q }: WorkspacePageSearchQuery) {
  if (!hasSearchableList(pathname))
    throw new PublicActionError('This page has no searchable list.', { code: 'not_found', status: 404 })
  const query = new URLSearchParams(params)
  query.set('q', q)
  query.set('page', '1')
  query.set('pageSize', String(resultLimit))
  const current = Object.fromEntries([...query.keys()].map(key => [key, query.get(key) ?? '']))
  if (pathname.startsWith(`${pagePath('/admin/docker')}/`)) return runtimeItems(pathname, current, user)
  return workflowItems(pathname, current, user)
}
