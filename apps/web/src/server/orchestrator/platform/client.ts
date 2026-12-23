import { z } from 'zod'
import { encodePathSegment } from '../path-segment'
import { emptyRequest, jsonRequest, streamRequest } from '../request'
import {
  gappsBuildPresetsSchema,
  gappsCacheClearedSchema,
  imageBuildContextFileSchema,
  imageBuildJobSchema,
  imageBuildRecipeSchema,
  latestImageBuildSchema,
  platformContainerDetailsSchema,
  platformContainerLogSchema,
  platformContainerSchema,
  platformContainerStatsSchema,
  platformContainerSummarySchema,
  platformImageDetailsSchema,
  platformImagePullSchema,
  platformInventoryImageSchema,
  platformNetworkDetachResponseSchema,
  platformNetworkDetailsSchema,
  platformNetworkSchema,
  platformRemovalResponseSchema,
  platformStartResponseSchema,
  platformStopResponseSchema,
  platformVolumeDetailsSchema,
  platformVolumeSchema,
  platformVolumeSizeCancelSchema,
  platformVolumeSizeRefreshSchema,
  workflowContainerSchema
} from './schemas'
import type {
  ContainerImageBuildKind,
  ContainerImageRecipeInput,
  StartContainerImageBuildInput,
  StartGappsBuildInput
} from '@/shared/contracts/platform'
import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

export const orchestratorPlatformClient = {
  listPlatformContainers(signal?: AbortSignal) {
    return emptyRequest('/platform/docker/containers', z.array(platformContainerSchema), { signal })
  },

  /** The containers that workflows can run on, without those of Rebroid. */
  listWorkflowContainers(timeoutMs?: number) {
    return emptyRequest('/platform/docker/workflow-containers', z.array(workflowContainerSchema), {
      ...(timeoutMs !== undefined && { timeoutMs })
    })
  },

  getPlatformContainer(id: string) {
    return emptyRequest(`/platform/docker/containers/${encodePathSegment(id)}`, platformContainerDetailsSchema)
  },

  getPlatformContainerSummary(id: string) {
    return emptyRequest(`/platform/docker/containers/${encodePathSegment(id)}/summary`, platformContainerSummarySchema)
  },

  getPlatformContainerLogs(id: string, tail = 500, sinceSeconds: number | null = null, signal?: AbortSignal) {
    const query = new URLSearchParams({ tail: String(tail) })
    if (sinceSeconds !== null) query.set('sinceSeconds', String(sinceSeconds))
    return emptyRequest(
      `/platform/docker/containers/${encodePathSegment(id)}/logs?${query.toString()}`,
      platformContainerLogSchema,
      { signal }
    )
  },

  getPlatformContainerStats(id: string, signal?: AbortSignal) {
    return emptyRequest(`/platform/docker/containers/${encodePathSegment(id)}/stats`, platformContainerStatsSchema, {
      signal
    })
  },

  listPlatformImages() {
    return emptyRequest('/platform/docker/images', z.array(platformInventoryImageSchema))
  },

  startPlatformImagePull(input: OrchestratorApiSchemas['PullContainerImageDto']) {
    return jsonRequest('/platform/container-images/pulls', 'POST', input, platformImagePullSchema)
  },

  getPlatformImagePull(id: string) {
    return emptyRequest(`/platform/container-images/pulls/${encodePathSegment(id)}`, platformImagePullSchema)
  },

  getPlatformImage(id: string) {
    return emptyRequest(`/platform/docker/images/${encodePathSegment(id)}`, platformImageDetailsSchema)
  },

  removePlatformImage(id: string, force = false) {
    const query = new URLSearchParams({ force: String(force) })
    return emptyRequest(
      `/platform/docker/images/${encodePathSegment(id)}?${query.toString()}`,
      platformRemovalResponseSchema,
      { method: 'DELETE' }
    )
  },

  listImageBuildContextFiles() {
    return emptyRequest('/platform/container-images/build-context', z.array(imageBuildContextFileSchema))
  },

  uploadImageBuildContextFile(
    input: ReadableStream<Uint8Array>,
    contextPath: string,
    contentType: string,
    signal?: AbortSignal,
    requestId?: string
  ) {
    const query = new URLSearchParams({ contextPath })
    return streamRequest(
      `/platform/container-images/build-context?${query.toString()}`,
      'POST',
      input,
      contentType,
      imageBuildContextFileSchema,
      { signal, ...(requestId && { headers: { 'x-request-id': requestId } }) }
    )
  },

  removeImageBuildContextFile(id: string) {
    return emptyRequest(
      `/platform/container-images/build-context/${encodePathSegment(id)}`,
      platformRemovalResponseSchema,
      {
        method: 'DELETE'
      }
    )
  },

  listImageBuildRecipes() {
    return emptyRequest('/platform/container-images/recipes', z.array(imageBuildRecipeSchema))
  },

  createImageBuildRecipe(input: ContainerImageRecipeInput) {
    return jsonRequest('/platform/container-images/recipes', 'POST', input, imageBuildRecipeSchema)
  },

  async getLatestImageBuild(buildKind: ContainerImageBuildKind) {
    const query = new URLSearchParams({ buildKind })
    const { job } = await emptyRequest(`/platform/container-images/builds/latest?${query}`, latestImageBuildSchema)
    return job
  },

  startImageBuild(input: StartContainerImageBuildInput) {
    return jsonRequest('/platform/container-images/builds', 'POST', input, imageBuildJobSchema)
  },

  getImageBuildJob(id: string) {
    return emptyRequest(`/platform/container-images/builds/${encodePathSegment(id)}`, imageBuildJobSchema)
  },

  cancelImageBuild(id: string) {
    return emptyRequest(`/platform/container-images/builds/${encodePathSegment(id)}/cancel`, imageBuildJobSchema, {
      method: 'POST'
    })
  },

  listGappsBuildPresets() {
    return emptyRequest('/platform/container-images/gapps-presets', gappsBuildPresetsSchema)
  },

  startGappsBuild(input: StartGappsBuildInput) {
    return jsonRequest('/platform/container-images/gapps-builds', 'POST', input, imageBuildJobSchema)
  },

  clearGappsCache(androidVersion: string) {
    return emptyRequest(
      `/platform/container-images/gapps-cache/${encodePathSegment(androidVersion)}`,
      gappsCacheClearedSchema,
      { method: 'DELETE' }
    )
  },

  listPlatformNetworks() {
    return emptyRequest('/platform/docker/networks', z.array(platformNetworkSchema))
  },

  getPlatformNetwork(id: string) {
    return emptyRequest(`/platform/docker/networks/${encodePathSegment(id)}`, platformNetworkDetailsSchema)
  },

  removePlatformNetwork(id: string) {
    return emptyRequest(`/platform/docker/networks/${encodePathSegment(id)}`, platformRemovalResponseSchema, {
      method: 'DELETE'
    })
  },

  detachPlatformNetworkContainer(networkId: string, containerId: string) {
    return emptyRequest(
      `/platform/docker/networks/${encodePathSegment(networkId)}/containers/${encodePathSegment(containerId)}`,
      platformNetworkDetachResponseSchema,
      { method: 'DELETE' }
    )
  },

  listPlatformVolumes(signal?: AbortSignal) {
    return emptyRequest('/platform/docker/volumes', z.array(platformVolumeSchema), { signal })
  },

  getPlatformVolume(name: string) {
    return emptyRequest(`/platform/docker/volumes/${encodePathSegment(name)}`, platformVolumeDetailsSchema)
  },

  /** Measures the named volumes, or every volume, in the background. */
  measurePlatformVolumeSizes(volumeNames?: string[]) {
    return jsonRequest(
      '/platform/docker/volumes/sizes/refresh',
      'POST',
      volumeNames ? { volumeNames } : {},
      platformVolumeSizeRefreshSchema
    )
  },

  removePlatformVolume(name: string) {
    return emptyRequest(`/platform/docker/volumes/${encodePathSegment(name)}`, platformRemovalResponseSchema, {
      method: 'DELETE'
    })
  },

  cancelPlatformVolumeSizeMeasurement() {
    return emptyRequest('/platform/docker/volumes/sizes/cancel', platformVolumeSizeCancelSchema, { method: 'POST' })
  },

  startPlatformContainer(id: string) {
    return emptyRequest(`/platform/docker/containers/${encodePathSegment(id)}/start`, platformStartResponseSchema, {
      method: 'POST'
    })
  },

  stopPlatformContainer(id: string) {
    return emptyRequest(`/platform/docker/containers/${encodePathSegment(id)}/stop`, platformStopResponseSchema, {
      method: 'POST'
    })
  },

  removePlatformContainer(id: string, force = false) {
    const query = new URLSearchParams({ force: String(force) })
    return emptyRequest(
      `/platform/docker/containers/${encodePathSegment(id)}?${query.toString()}`,
      platformRemovalResponseSchema,
      {
        method: 'DELETE'
      }
    )
  }
}
