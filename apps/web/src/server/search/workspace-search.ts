import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { orchestratorApkUploadsClient } from '@/server/orchestrator/applications/apk-client'
import { listApplicationGallery } from '@/server/orchestrator/applications/application-gallery-query'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadExternalDeviceInventory } from '@/server/orchestrator/external-devices/operations'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import {
  apkSearchArtwork,
  managedDeviceSearchArtwork,
  externalDeviceSearchArtwork
} from '@/shared/contracts/workspace-search'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { getAppStatusLabel } from '@/shared/model/applications/app-status-label'
import { externalDeviceHref, externalDeviceStatusLabel } from '@/shared/model/applications/external-device-links'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { searchWorkspaceCandidates } from '@/shared/model/workspace-search'
import { hasPermission } from '@/shared/permissions/permissions'
import type { WorkspaceSearchCandidate, WorkspaceSearchResponse } from '@/shared/contracts/workspace-search'

type User = Awaited<ReturnType<typeof getCurrentUserContext>>
type FeatureFlags = Awaited<ReturnType<typeof loadFeatureFlags>>
type Candidates = Promise<WorkspaceSearchCandidate[]>

const managedDeviceCandidates = (user: User): Candidates =>
  listApplicationGallery(user).then(devices =>
    devices.map(device => ({
      area: 'Devices',
      id: device.id,
      artwork: managedDeviceSearchArtwork(`/api/device-icons/${encodeURIComponent(device.id)}`),
      title: device.name,
      href: appResourceHref(device.id),
      detail: `Managed by Rebroid · ${getAppStatusLabel(device.status, device.lifecycleStage)}`,
      fields: [
        ['APK', device.apkLabel],
        ['Package', device.apkPackageName],
        ['Owner', device.ownerDisplayName]
      ]
    }))
  )

const externalDeviceCandidates = async (flags: Promise<FeatureFlags>): Candidates => {
  if (!isFeatureEffective(await flags, 'feature.external-devices')) return []
  const { devices } = await loadExternalDeviceInventory('api')
  return devices.map(device => ({
    area: 'Devices',
    id: device.id,
    title: device.name,
    href: externalDeviceHref(device.id),
    artwork: externalDeviceSearchArtwork,
    detail: `External · ${externalDeviceStatusLabel[device.connection.state]}`
  }))
}

const apkCandidates = (user: User): Candidates =>
  orchestratorApkUploadsClient.listChoices(user.ownerUserId).then(choices =>
    choices.map(apk => ({
      area: 'APK library',
      id: apk.id,
      artwork: apkSearchArtwork(apk.id),
      title: apk.displayName ?? apk.originalName,
      href: `/apks?${new URLSearchParams({ apk: apk.id })}`,
      detail: apk.packageName ?? apk.originalName,
      fields: [
        ['File', apk.originalName],
        ['Package', apk.packageName],
        ['SHA-256', apk.sha256]
      ]
    }))
  )

const workflowCandidates = async (user: User, flags: Promise<FeatureFlags>): Candidates => {
  if (!isFeatureEffective(await flags, 'feature.workflows')) return []
  const workflows = await orchestratorAutomationsClient.listOptions(user.ownerUserId)
  return workflows.map(workflow => ({
    area: 'Workflows',
    id: workflow.id,
    title: workflow.name,
    href: `/automations/${encodeURIComponent(workflow.id)}`,
    detail: workflow.description || 'Workflow',
    fields: [['Description', workflow.description], ...workflow.tags.map(tag => ['Tag', tag.name] as const)]
  }))
}

const canBrowseApks = (user: User) =>
  hasPermission(user.permissions, 'applications:create') || hasPermission(user.permissions, 'applications:update-apk')

/** Keeps fulfilled candidates; forbidden or missing sources are empty, other failures make the result partial. */
const settleCandidates = async (sources: Candidates[]) => {
  let partial = false
  const settled = await Promise.allSettled(sources)
  const candidates = settled.flatMap(result => {
    if (result.status === 'fulfilled') return result.value
    const error: unknown = result.reason
    if (error instanceof PublicActionError || error instanceof OrchestratorRequestError) {
      if (error.status === 401) throw error
      if (error.status === 403 || error.status === 404) return []
    }
    partial = true
    return []
  })
  return { candidates, partial }
}

/** Searches devices, APKs and workflows the user may see, for the workspace search menu. */
export async function searchWorkspace(params: URLSearchParams): Promise<WorkspaceSearchResponse> {
  const user = await getCurrentUserContext('api')
  const term = params.get('q')?.trim() ?? ''
  if (term.length > 200)
    throw new PublicActionError('Search supports up to 200 characters.', { code: 'validation', status: 400 })
  if (!term) return { items: [], partial: false }

  const exclude = params.get('exclude')
  const searchDevices = exclude !== 'Devices'
  const searchWorkflows = exclude !== 'Workflows' && hasPermission(user.permissions, 'automations:manage')
  const needsFlags = searchDevices || searchWorkflows
  const flags = needsFlags ? loadFeatureFlags() : Promise.resolve(null)
  const sources: Candidates[] = []
  if (searchDevices) sources.push(managedDeviceCandidates(user), externalDeviceCandidates(flags))
  if (exclude !== 'APK library' && canBrowseApks(user)) sources.push(apkCandidates(user))
  if (searchWorkflows) sources.push(workflowCandidates(user, flags))

  const settled = await settleCandidates(sources)
  const partial = settled.partial || (needsFlags && !(await flags))
  return {
    ...searchWorkspaceCandidates(settled.candidates, term, { refine: !partial && params.get('refine') === '1' }),
    partial
  }
}
