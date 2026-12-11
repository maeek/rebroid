import { encodePathSegment } from '../path-segment'
import { emptyRequest, jsonRequest, streamRequest } from '../request'
import type {
  ContainerImageBuildContextFile,
  ContainerImageBuildJob,
  ContainerImageBuildKind,
  ContainerImageBuildRecipe,
  ContainerImageRecipeInput,
  PlatformContainer,
  PlatformContainerDetails,
  PlatformContainerLog,
  PlatformContainerStats,
  PlatformContainerSummary,
  PlatformImage,
  PlatformImageDetails,
  PlatformImagePull,
  PlatformNetwork,
  PlatformNetworkDetails,
  StartContainerImageBuildInput,
  GappsBuildPresetsResponse,
  StartGappsBuildInput
} from '@/shared/contracts/platform'
import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

export const orchestratorPlatformClient = {
  listPlatformContainers(signal?: AbortSignal) {
    return emptyRequest<PlatformContainer[]>('/platform/docker/containers', { signal })
  },

  getPlatformContainer(id: string) {
    return emptyRequest<PlatformContainerDetails>(`/platform/docker/containers/${encodePathSegment(id)}`)
  },

  getPlatformContainerSummary(id: string) {
    return emptyRequest<PlatformContainerSummary>(`/platform/docker/containers/${encodePathSegment(id)}/summary`)
  },

  getPlatformContainerLogs(id: string, tail = 500, sinceSeconds: number | null = null) {
    const query = new URLSearchParams({ tail: String(tail) })
    if (sinceSeconds !== null) query.set('sinceSeconds', String(sinceSeconds))
    return emptyRequest<PlatformContainerLog>(
      `/platform/docker/containers/${encodePathSegment(id)}/logs?${query.toString()}`
    )
  },

  getPlatformContainerStats(id: string) {
    return emptyRequest<PlatformContainerStats>(`/platform/docker/containers/${encodePathSegment(id)}/stats`)
  },

  listPlatformImages() {
    return emptyRequest<PlatformImage[]>('/platform/docker/images')
  },

  startPlatformImagePull(input: OrchestratorApiSchemas['PullContainerImageDto']) {
    return jsonRequest<PlatformImagePull>('/platform/container-images/pulls', 'POST', input)
  },

  getPlatformImagePull(id: string) {
    return emptyRequest<PlatformImagePull>(`/platform/container-images/pulls/${encodePathSegment(id)}`)
  },

  getPlatformImage(id: string) {
    return emptyRequest<PlatformImageDetails>(`/platform/docker/images/${encodePathSegment(id)}`)
  },

  removePlatformImage(id: string, force = false) {
    const query = new URLSearchParams({ force: String(force) })
    return emptyRequest<{ id: string; removed: boolean }>(
      `/platform/docker/images/${encodePathSegment(id)}?${query.toString()}`,
      { method: 'DELETE' }
    )
  },

  listImageBuildContextFiles() {
    return emptyRequest<ContainerImageBuildContextFile[]>('/platform/container-images/build-context')
  },

  uploadImageBuildContextFile(
    input: ReadableStream<Uint8Array>,
    contextPath: string,
    contentType: string,
    signal?: AbortSignal,
    requestId?: string
  ) {
    const query = new URLSearchParams({ contextPath })
    return streamRequest<ContainerImageBuildContextFile>(
      `/platform/container-images/build-context?${query.toString()}`,
      'POST',
      input,
      contentType,
      { signal, ...(requestId && { headers: { 'x-request-id': requestId } }) }
    )
  },

  removeImageBuildContextFile(id: string) {
    return emptyRequest<{ id: string; removed: boolean }>(
      `/platform/container-images/build-context/${encodePathSegment(id)}`,
      {
        method: 'DELETE'
      }
    )
  },

  listImageBuildRecipes() {
    return emptyRequest<ContainerImageBuildRecipe[]>('/platform/container-images/recipes')
  },

  createImageBuildRecipe(input: ContainerImageRecipeInput) {
    return jsonRequest<ContainerImageBuildRecipe>('/platform/container-images/recipes', 'POST', input)
  },

  async getLatestImageBuild(buildKind: ContainerImageBuildKind) {
    const query = new URLSearchParams({ buildKind })
    const { job } = await emptyRequest<OrchestratorApiSchemas['LatestContainerImageBuildDto']>(
      `/platform/container-images/builds/latest?${query}`
    )
    return job
  },

  startImageBuild(input: StartContainerImageBuildInput) {
    return jsonRequest<ContainerImageBuildJob>('/platform/container-images/builds', 'POST', input)
  },

  getImageBuildJob(id: string) {
    return emptyRequest<ContainerImageBuildJob>(`/platform/container-images/builds/${encodePathSegment(id)}`)
  },

  cancelImageBuild(id: string) {
    return emptyRequest<ContainerImageBuildJob>(`/platform/container-images/builds/${encodePathSegment(id)}/cancel`, {
      method: 'POST'
    })
  },

  listGappsBuildPresets() {
    return emptyRequest<GappsBuildPresetsResponse>('/platform/container-images/gapps-presets')
  },

  startGappsBuild(input: StartGappsBuildInput) {
    return jsonRequest<ContainerImageBuildJob>('/platform/container-images/gapps-builds', 'POST', input)
  },

  clearGappsCache(androidVersion: string) {
    return emptyRequest<{ androidVersion: string; cleared: boolean }>(
      `/platform/container-images/gapps-cache/${encodePathSegment(androidVersion)}`,
      { method: 'DELETE' }
    )
  },

  listPlatformNetworks() {
    return emptyRequest<PlatformNetwork[]>('/platform/docker/networks')
  },

  getPlatformNetwork(id: string) {
    return emptyRequest<PlatformNetworkDetails>(`/platform/docker/networks/${encodePathSegment(id)}`)
  },

  removePlatformNetwork(id: string) {
    return emptyRequest<{ id: string; removed: boolean }>(`/platform/docker/networks/${encodePathSegment(id)}`, {
      method: 'DELETE'
    })
  },

  stopPlatformContainer(id: string) {
    return emptyRequest<{ id: string; stopped: boolean }>(`/platform/docker/containers/${encodePathSegment(id)}/stop`, {
      method: 'POST'
    })
  },

  removePlatformContainer(id: string, force = false) {
    const query = new URLSearchParams({ force: String(force) })
    return emptyRequest<{ id: string; removed: boolean }>(
      `/platform/docker/containers/${encodePathSegment(id)}?${query.toString()}`,
      {
        method: 'DELETE'
      }
    )
  }
}
