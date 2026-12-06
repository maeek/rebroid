import { z } from 'zod'
import {
  historyQueryFromSearchParams,
  workflowGridQueryFromSearchParams
} from '@/features/automations/pages/workflow-grid-query'
import { platformGridQueryFromSearchParams } from '@/features/platform/pages/platform-grid-search'
import { PublicActionError } from '@/server/errors/public-action-error'
import { runRouteHandler } from '@/server/http/route-handler'
import { parseBoundedRouteJson } from '@/server/http/route-input'
import { assertAutomationPermission } from '@/server/orchestrator/automations/action-helpers'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { listWorkflowDeviceNames } from '@/server/orchestrator/automations/workflow-device-options'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { listPlatformContainersGridAction } from '@/server/orchestrator/platform/container-actions'
import { listPlatformImagesGridAction } from '@/server/orchestrator/platform/image-actions'
import { listPlatformNetworksGridAction } from '@/server/orchestrator/platform/network-actions'
import { hasWorkspacePageSearch, workflowHistoryPath } from '@/shared/contracts/workspace-search'
import { imageDisplayName } from '@/shared/model/runtime-image/image-display-name'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import type { WorkspacePageSearchQuery, WorkspaceSearchItem } from '@/shared/contracts/workspace-search'

const input = z.strictObject({
  pathname: z.string().max(256),
  params: z.string().max(8192),
  q: z.string().trim().max(200)
}) satisfies z.ZodType<WorkspacePageSearchQuery>

const resultLimit = 8
type PageParams = Record<string, string>
type User = Awaited<ReturnType<typeof getCurrentUserContext>>

async function runtimeItems(path: string, params: PageParams, user: User): Promise<WorkspaceSearchItem[]> {
  if (!user.isPlatformAdmin)
    throw new PublicActionError('Administrator access is required.', { code: 'forbidden', status: 403 })
  const query = platformGridQueryFromSearchParams(params)
  if (path === '/runtime/containers') {
    const { items } = await listPlatformContainersGridAction(query)
    return items.slice(0, resultLimit).map(container => ({
      area: 'Containers',
      title: container.names[0] ?? container.shortId,
      detail: container.image,
      href: `/runtime/containers/${encodeURIComponent(container.id)}`
    }))
  }
  if (path === '/runtime/images') {
    const { items } = await listPlatformImagesGridAction(query)
    return items.slice(0, resultLimit).map(image => ({
      area: 'Images',
      title: imageDisplayName(image),
      detail: image.shortId,
      href: `/runtime/images/${encodeURIComponent(image.id)}`
    }))
  }
  const { items } = await listPlatformNetworksGridAction(query)
  return items.slice(0, resultLimit).map(network => ({
    area: 'Networks',
    title: network.name,
    detail: network.driver,
    href: `/runtime/networks/${encodeURIComponent(network.id)}`
  }))
}

async function workflowItems(path: string, params: PageParams, user: User): Promise<WorkspaceSearchItem[]> {
  assertAutomationPermission(user, 'automations:manage')
  const flags = await loadFeatureFlags()
  if (!flags)
    throw new PublicActionError('Workflow search is unavailable.', { code: 'upstream_unavailable', status: 503 })
  if (!flags.features.some(flag => flag.key === 'feature.workflows' && flag.effective))
    throw new PublicActionError('Feature unavailable.', { code: 'not_found', status: 404 })
  if (path === '/automations') {
    const { items } = await orchestratorAutomationsClient.listGrid(
      user.ownerUserId,
      workflowGridQueryFromSearchParams(params)
    )
    return items.map(workflow => ({
      area: 'Workflows',
      title: workflow.name,
      detail: workflow.description || 'Workflow',
      href: `/automations/${encodeURIComponent(workflow.id)}`
    }))
  }
  if (path === '/automations/triggers') {
    const { items } = await orchestratorAutomationsClient.listTriggersGrid(user.ownerUserId, {
      ...workflowGridQueryFromSearchParams(params),
      enabled: params.enabled === 'true' || params.enabled === 'false' ? params.enabled : undefined
    })
    return items.map(schedule => ({
      area: 'Schedules',
      title: schedule.name,
      detail: schedule.description || 'Schedule',
      href: `/automations/${encodeURIComponent(schedule.automationId)}#schedule-${encodeURIComponent(schedule.id)}`
    }))
  }
  const workflowId = workflowHistoryPath.exec(path)?.[1]
  const targets = await listWorkflowDeviceNames(user)
  const matchingTargetIds = params.q
    ? targets.filter(target => target.name.toLowerCase().includes(params.q.toLowerCase())).map(target => target.id)
    : []
  const { items } = await orchestratorAutomationsClient.searchRunHistory(
    user.ownerUserId,
    workflowId,
    historyQueryFromSearchParams(params),
    matchingTargetIds
  )
  const targetNames = new Map(targets.map(target => [target.id, target.name]))
  return items.map(run => ({
    area: 'Runs',
    title: `Run ${run.id}`,
    detail: `${targetNames.get(run.targetDeviceId) ?? run.targetDeviceId} · ${run.status}`,
    href: workflowTraceHref(run.automationId, run.id)
  }))
}

export const POST = (request: Request) =>
  runRouteHandler(async () => {
    const user = await getCurrentUserContext('api')
    const { pathname, params, q } = await parseBoundedRouteJson(request, input, {
      maxBytes: 16 * 1024,
      invalidMessage: 'Invalid page search.',
      tooLargeMessage: 'Page search is too large.'
    })
    if (!hasWorkspacePageSearch(pathname, params))
      throw new PublicActionError('This page has no searchable list.', { code: 'not_found', status: 404 })
    const query = new URLSearchParams(params)
    query.set('q', q)
    query.set('page', '1')
    query.set('pageSize', String(resultLimit))
    const current = Object.fromEntries([...query.keys()].map(key => [key, query.get(key) ?? '']))
    if (pathname.startsWith('/runtime/')) return runtimeItems(pathname, current, user)
    return workflowItems(pathname, current, user)
  })
