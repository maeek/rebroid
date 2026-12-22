import { getTranslations } from 'next-intl/server'
import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { orchestratorApkUploadsClient } from '@/server/orchestrator/applications/apk-client'
import { listApplicationGallery } from '@/server/orchestrator/applications/application-gallery-query'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadExternalDeviceInventory } from '@/server/orchestrator/external-devices/operations'
import { loadFeatureFlags, readWhileOn } from '@/server/orchestrator/features'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import {
  apkSearchArtwork,
  managedDeviceSearchArtwork,
  externalDeviceSearchArtwork
} from '@/shared/contracts/workspace-search'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { getAppStatusKey } from '@/shared/model/applications/app-status-label'
import { externalDeviceHref } from '@/shared/model/applications/external-device-links'
import { searchWorkspaceCandidates } from '@/shared/model/workspace-search'
import { pagePath } from '@/shared/navigation/path'
import { canBrowseApks } from '@/shared/permissions/applications'
import { hasPermission } from '@/shared/permissions/permissions'
import type { AndroidApplicationLifecycleStage, AndroidApplicationStatus } from '@/shared/contracts/application'
import type { WorkspaceSearchCandidate, WorkspaceSearchResponse } from '@/shared/contracts/workspace-search'
import type { MachineKindId } from '@/shared/model/machines/machine-kinds'

type User = Awaited<ReturnType<typeof getCurrentUserContext>>
type Candidates = Promise<WorkspaceSearchCandidate[]>

/**
 * Search text the server writes in the request's language. The `area` names stay English identifiers, which the
 * search menu translates.
 */
const searchText = async () => ({
  t: await getTranslations('shell.search.server'),
  appState: await getTranslations('applications.state.app'),
  externalState: await getTranslations('applications.state.external')
})
type SearchText = Awaited<ReturnType<typeof searchText>>

const appStateLabel = (text: SearchText, status: AndroidApplicationStatus, stage: AndroidApplicationLifecycleStage) => {
  const key = getAppStatusKey(status, stage) as Parameters<SearchText['appState']>[0]
  return text.appState.has(key) ? text.appState(key) : key
}

const managedDeviceCandidates = async (text: SearchText, user: User): Candidates => {
  const devices = await readWhileOn('feature.android', () => listApplicationGallery(user), [])
  return devices.map(device => ({
    area: 'Devices',
    id: device.id,
    artwork: managedDeviceSearchArtwork(`/api/device-icons/${encodeURIComponent(device.id)}`),
    title: device.name,
    href: appResourceHref(device.id),
    detail: text.t('managedDetail', { status: appStateLabel(text, device.status, device.lifecycleStage) }),
    fields: [
      [text.t('fields.apk'), device.apkLabel],
      [text.t('fields.package'), device.apkPackageName],
      [text.t('fields.owner'), device.ownerDisplayName]
    ]
  }))
}

const externalDeviceCandidates = async (text: SearchText): Candidates => {
  const devices = await readWhileOn(
    'feature.external-devices',
    async () => (await loadExternalDeviceInventory('api')).devices,
    []
  )
  return devices.map(device => {
    const state = device.connection.state
    return {
      area: 'Devices',
      id: device.id,
      title: device.name,
      href: externalDeviceHref(device.id),
      artwork: externalDeviceSearchArtwork,
      detail: text.t('externalDetail', {
        status: text.externalState.has(state) ? text.externalState(state) : state
      })
    }
  })
}

/** Null for a kind that search does not cover. */
const machineCandidates: Record<MachineKindId, ((text: SearchText, user: User) => Candidates) | null> = {
  android: managedDeviceCandidates,
  external: externalDeviceCandidates,
  'virtual-machine': null
}

const apkCandidates = async (user: User, text: SearchText): Candidates => {
  const choices = await readWhileOn(
    'feature.android',
    () => orchestratorApkUploadsClient.listChoices(user.ownerUserId),
    []
  )
  return choices.map(apk => ({
    area: 'APK library',
    id: apk.id,
    artwork: apkSearchArtwork(apk.id),
    title: apk.displayName ?? apk.originalName,
    href: pagePath('/registry/apks/[id]', { id: apk.id }),
    detail: apk.packageName ?? apk.originalName,
    fields: [
      [text.t('fields.file'), apk.originalName],
      [text.t('fields.package'), apk.packageName],
      [text.t('fields.sha256'), apk.sha256]
    ]
  }))
}

const workflowCandidates = async (user: User, text: SearchText): Candidates => {
  const workflows = await readWhileOn(
    'feature.workflows',
    () => orchestratorAutomationsClient.listOptions(user.ownerUserId),
    []
  )
  return workflows.map(workflow => ({
    area: 'Workflows',
    id: workflow.id,
    title: workflow.name,
    href: pagePath('/automations/workflows/[id]', { id: workflow.id }),
    detail: workflow.description || text.t('workflowDetail'),
    fields: [
      [text.t('fields.description'), workflow.description],
      ...workflow.tags.map(tag => [text.t('fields.tag'), tag.name] as const)
    ]
  }))
}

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
    throw new PublicActionError('Search supports up to 200 characters.', {
      code: 'validation',
      status: 400,
      messageKey: 'shell.search.server.tooLong'
    })
  if (!term) return { items: [], partial: false }
  const text = await searchText()

  const exclude = params.get('exclude')
  const searchDevices = exclude !== 'Devices'
  const searchWorkflows = exclude !== 'Workflows' && hasPermission(user.permissions, 'automations:manage')
  const searchApks = exclude !== 'APK library' && canBrowseApks(user.permissions)
  const needsFlags = searchDevices || searchWorkflows || searchApks
  // The sources share this read. A later one could succeed after they left devices out, and hide that.
  const flags = needsFlags ? loadFeatureFlags() : Promise.resolve(null)
  const sources: Candidates[] = []
  if (searchDevices) sources.push(...Object.values(machineCandidates).flatMap(read => read?.(text, user) ?? []))
  if (searchApks) sources.push(apkCandidates(user, text))
  if (searchWorkflows) sources.push(workflowCandidates(user, text))

  const settled = await settleCandidates(sources)
  const partial = settled.partial || (needsFlags && !(await flags))
  return {
    ...searchWorkspaceCandidates(settled.candidates, term, { refine: !partial && params.get('refine') === '1' }),
    partial
  }
}
