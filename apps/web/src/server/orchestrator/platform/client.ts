import {
  gappsBuildPresetsSchema,
  gappsCacheClearSchema,
  imageBuildContextFileRemovalSchema,
  imageBuildContextFileSchema,
  imageBuildJobSchema,
  imageBuildRecipeSchema,
  imagePullSchema,
  latestImageBuildSchema
} from '@rebroid/core/contracts/container-images'
import {
  containerCopySchema,
  containerSettingsSchema,
  containerUpdateCheckSchema,
  containerUpdateSchema,
  dockerContainerChangeSchema,
  dockerContainerDetailsSchema,
  dockerContainerLogSchema,
  dockerContainerProcessesSchema,
  dockerContainerRowSchema,
  dockerContainerStartSchema,
  dockerContainerStatsSchema,
  dockerContainerStopSchema,
  dockerEngineSchema,
  dockerHostSchema,
  dockerImageDetailsSchema,
  dockerInventoryImageSchema,
  dockerNetworkConnectSchema,
  dockerNetworkDetachSchema,
  dockerNetworkDetailsSchema,
  dockerNetworkSchema,
  dockerRemovalSchema,
  dockerVolumeDetailsSchema,
  dockerVolumeSchema,
  dockerVolumeSizeCancelSchema,
  dockerVolumeSizeRefreshSchema,
  imageUpdateCheckSchema,
  startedContainerUpdateSchema,
  workflowContainerSchema
} from '@rebroid/core/contracts/docker'
import { containerMetricsSchema, hostMetricsSchema } from '@rebroid/core/contracts/metrics'
import { z } from 'zod'
import { isLocalDockerHost, localDockerHostId } from '@/shared/model/platform/docker-host'
import { startedBy } from '../jobs/client'
import { encodePathSegment } from '../path-segment'
import { emptyRequest, jsonRequest, OrchestratorRequestError, streamRequest } from '../request'
import type { ResponseParser } from '../response-schema'
import type {
  ContainerImageBuildKind,
  ContainerImageRecipeInput,
  StartContainerImageBuildInput,
  StartGappsBuildInput
} from '@/shared/contracts/platform'
import type { PullImage } from '@rebroid/core/contracts/container-images'
import type {
  ConnectNetworkContainer,
  CopyContainer,
  MeasureVolumeSizes,
  RenameDockerContainer,
  StartContainerEdit,
  StartContainerUpdate
} from '@rebroid/core/contracts/docker'
import type { MetricRange } from '@rebroid/core/contracts/metric-values'

/**
 * The code of an unavailable engine is about Rebroid's own, and so are the texts for it. Another host that does not
 * answer is an unavailable host.
 */
const hostFailure = (hostId: string, error: unknown) => {
  if (isLocalDockerHost(hostId) || !(error instanceof OrchestratorRequestError)) return error
  if (error.details?.code !== 'container_engine_unavailable') return error
  return new OrchestratorRequestError(error.message, error.status, error.requestId, {
    ...error.details,
    code: 'host_unavailable'
  })
}

/** Waits for an answer about one Docker host. */
const fromDockerHost = async <T>(hostId: string, answer: Promise<T>): Promise<T> => {
  try {
    return await answer
  } catch (error) {
    throw hostFailure(hostId, error)
  }
}

const dockerHostRequest = <T>(
  hostId: string,
  path: string,
  parser: ResponseParser<T>,
  init?: Parameters<typeof emptyRequest>[2]
) => fromDockerHost(hostId, emptyRequest(`/platform/docker/hosts/${encodePathSegment(hostId)}/${path}`, parser, init))

/** The orchestrator stops asking the registries after 80 s. */
const updateCheckTimeoutMs = 100_000

/** A container gets its own time to stop, which the engine adapter ends after a minute. */
const containerStopTimeoutMs = 90_000

/** It asks the engine for a few things at once, and a host has 30 s for them. */
const containerSettingsTimeoutMs = 35_000

/** A host has 90 s to create a copy, join it to its networks and start it. */
const containerCopyTimeoutMs = 100_000

/** What changes a container that is not a machine, besides its start and stop. */
export type ContainerChange = 'restart' | 'kill' | 'pause' | 'unpause'

export const orchestratorPlatformClient = {
  /** The hosts with a container engine, Rebroid's own first, also while one is away. */
  listDockerHosts(signal?: AbortSignal) {
    return emptyRequest('/platform/docker/hosts', z.array(dockerHostSchema), { signal })
  },

  /** How the engine of a host is set up and what it holds, asked now. */
  getDockerEngine(hostId: string, signal?: AbortSignal) {
    return dockerHostRequest(hostId, 'engine', dockerEngineSchema, { signal })
  },

  listPlatformContainers(hostId: string, signal?: AbortSignal) {
    return dockerHostRequest(hostId, 'containers', z.array(dockerContainerRowSchema), { signal })
  },

  /** The containers that workflows can run on, without those of Rebroid. */
  listWorkflowContainers(timeoutMs?: number) {
    return emptyRequest('/platform/docker/workflow-containers', z.array(workflowContainerSchema), {
      ...(timeoutMs !== undefined && { timeoutMs })
    })
  },

  getPlatformContainer(hostId: string, id: string) {
    return dockerHostRequest(hostId, `containers/${encodePathSegment(id)}`, dockerContainerDetailsSchema)
  },

  getPlatformContainerLogs(
    hostId: string,
    id: string,
    tail = 500,
    sinceSeconds: number | null = null,
    signal?: AbortSignal
  ) {
    const query = new URLSearchParams({ tail: String(tail) })
    if (sinceSeconds !== null) query.set('sinceSeconds', String(sinceSeconds))
    return dockerHostRequest(
      hostId,
      `containers/${encodePathSegment(id)}/logs?${query.toString()}`,
      dockerContainerLogSchema,
      { signal }
    )
  },

  getPlatformContainerStats(hostId: string, id: string, signal?: AbortSignal) {
    return dockerHostRequest(hostId, `containers/${encodePathSegment(id)}/stats`, dockerContainerStatsSchema, {
      signal
    })
  },

  getPlatformContainerProcesses(hostId: string, id: string, signal?: AbortSignal) {
    return dockerHostRequest(hostId, `containers/${encodePathSegment(id)}/processes`, dockerContainerProcessesSchema, {
      signal
    })
  },

  getContainerMetrics(hostId: string, id: string, range: MetricRange, signal?: AbortSignal) {
    return dockerHostRequest(
      hostId,
      `containers/${encodePathSegment(id)}/metrics?range=${range}`,
      containerMetricsSchema,
      { signal }
    )
  },

  getHostMetrics(hostId: string, range: MetricRange, signal?: AbortSignal) {
    return emptyRequest(`/platform/hosts/${encodePathSegment(hostId)}/metrics?range=${range}`, hostMetricsSchema, {
      signal
    })
  },

  listPlatformImages(hostId: string, signal?: AbortSignal) {
    return dockerHostRequest(hostId, 'images', z.array(dockerInventoryImageSchema), { signal })
  },

  checkImageUpdates(hostId: string, userId: string, signal?: AbortSignal) {
    return dockerHostRequest(hostId, 'images/check', imageUpdateCheckSchema, {
      method: 'POST',
      headers: startedBy(userId),
      signal,
      timeoutMs: updateCheckTimeoutMs
    })
  },

  startPlatformImagePull(hostId: string, image: string, userId?: string) {
    const input = { hostId, image } satisfies PullImage
    return fromDockerHost(
      hostId,
      jsonRequest('/platform/container-images/pulls', 'POST', input, imagePullSchema, { headers: startedBy(userId) })
    )
  },

  getPlatformImagePull(id: string) {
    return emptyRequest(`/platform/container-images/pulls/${encodePathSegment(id)}`, imagePullSchema)
  },

  getPlatformImage(hostId: string, id: string, signal?: AbortSignal) {
    return dockerHostRequest(hostId, `images/${encodePathSegment(id)}`, dockerImageDetailsSchema, { signal })
  },

  removePlatformImage(hostId: string, id: string, force = false) {
    const query = new URLSearchParams({ force: String(force) })
    return dockerHostRequest(hostId, `images/${encodePathSegment(id)}?${query.toString()}`, dockerRemovalSchema, {
      method: 'DELETE'
    })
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
      imageBuildContextFileRemovalSchema,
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
      gappsCacheClearSchema,
      { method: 'DELETE' }
    )
  },

  listPlatformNetworks(hostId: string, signal?: AbortSignal) {
    return dockerHostRequest(hostId, 'networks', z.array(dockerNetworkSchema), { signal })
  },

  getPlatformNetwork(hostId: string, id: string) {
    return dockerHostRequest(hostId, `networks/${encodePathSegment(id)}`, dockerNetworkDetailsSchema)
  },

  removePlatformNetwork(hostId: string, id: string) {
    return dockerHostRequest(hostId, `networks/${encodePathSegment(id)}`, dockerRemovalSchema, {
      method: 'DELETE'
    })
  },

  connectPlatformNetworkContainer(hostId: string, networkId: string, input: ConnectNetworkContainer) {
    return fromDockerHost(
      hostId,
      jsonRequest(
        `/platform/docker/hosts/${encodePathSegment(hostId)}/networks/${encodePathSegment(networkId)}/containers`,
        'POST',
        input,
        dockerNetworkConnectSchema
      )
    )
  },

  detachPlatformNetworkContainer(hostId: string, networkId: string, containerId: string) {
    return dockerHostRequest(
      hostId,
      `networks/${encodePathSegment(networkId)}/containers/${encodePathSegment(containerId)}`,
      dockerNetworkDetachSchema,
      { method: 'DELETE' }
    )
  },

  listPlatformVolumes(hostId: string, signal?: AbortSignal) {
    return dockerHostRequest(hostId, 'volumes', z.array(dockerVolumeSchema), { signal })
  },

  getPlatformVolume(hostId: string, name: string) {
    return dockerHostRequest(hostId, `volumes/${encodePathSegment(name)}`, dockerVolumeDetailsSchema)
  },

  /** Measures the named volumes, or every volume, in the background. Only Rebroid's own host has sizes. */
  measurePlatformVolumeSizes(volumeNames?: string[]) {
    return jsonRequest(
      `/platform/docker/hosts/${localDockerHostId}/volumes/sizes/refresh`,
      'POST',
      { volumeNames } satisfies MeasureVolumeSizes,
      dockerVolumeSizeRefreshSchema
    )
  },

  removePlatformVolume(hostId: string, name: string) {
    return dockerHostRequest(hostId, `volumes/${encodePathSegment(name)}`, dockerRemovalSchema, {
      method: 'DELETE'
    })
  },

  cancelPlatformVolumeSizeMeasurement() {
    return dockerHostRequest(localDockerHostId, 'volumes/sizes/cancel', dockerVolumeSizeCancelSchema, {
      method: 'POST'
    })
  },

  startPlatformContainer(hostId: string, id: string) {
    return dockerHostRequest(hostId, `containers/${encodePathSegment(id)}/start`, dockerContainerStartSchema, {
      method: 'POST'
    })
  },

  stopPlatformContainer(hostId: string, id: string) {
    return dockerHostRequest(hostId, `containers/${encodePathSegment(id)}/stop`, dockerContainerStopSchema, {
      method: 'POST',
      timeoutMs: containerStopTimeoutMs
    })
  },

  changePlatformContainer(hostId: string, id: string, change: ContainerChange) {
    return dockerHostRequest(hostId, `containers/${encodePathSegment(id)}/${change}`, dockerContainerChangeSchema, {
      method: 'POST',
      ...(change === 'restart' && { timeoutMs: containerStopTimeoutMs })
    })
  },

  renamePlatformContainer(hostId: string, id: string, name: string) {
    return fromDockerHost(
      hostId,
      jsonRequest(
        `/platform/docker/hosts/${encodePathSegment(hostId)}/containers/${encodePathSegment(id)}/rename`,
        'POST',
        { name } satisfies RenameDockerContainer,
        dockerContainerChangeSchema
      )
    )
  },

  checkContainerUpdates(hostId: string, userId: string, signal?: AbortSignal) {
    return dockerHostRequest(hostId, 'container-updates/check', containerUpdateCheckSchema, {
      method: 'POST',
      headers: startedBy(userId),
      signal,
      timeoutMs: updateCheckTimeoutMs
    })
  },

  startContainerUpdate(hostId: string, containerId: string, userId: string) {
    return fromDockerHost(
      hostId,
      jsonRequest(
        `/platform/docker/hosts/${encodePathSegment(hostId)}/container-updates`,
        'POST',
        { containerId } satisfies StartContainerUpdate,
        startedContainerUpdateSchema,
        { headers: startedBy(userId) }
      )
    )
  },

  /** What an edit or a copy starts from, with the values of variables. */
  getContainerSettings(hostId: string, id: string) {
    return dockerHostRequest(hostId, `containers/${encodePathSegment(id)}/settings`, containerSettingsSchema, {
      timeoutMs: containerSettingsTimeoutMs
    })
  },

  /** Its progress is that of a container update. */
  startContainerEdit(hostId: string, edit: StartContainerEdit) {
    return fromDockerHost(
      hostId,
      jsonRequest(
        `/platform/docker/hosts/${encodePathSegment(hostId)}/container-edits`,
        'POST',
        edit,
        startedContainerUpdateSchema
      )
    )
  },

  copyContainer(hostId: string, id: string, copy: CopyContainer) {
    return fromDockerHost(
      hostId,
      jsonRequest(
        `/platform/docker/hosts/${encodePathSegment(hostId)}/containers/${encodePathSegment(id)}/copies`,
        'POST',
        copy,
        containerCopySchema,
        { timeoutMs: containerCopyTimeoutMs }
      )
    )
  },

  /** Of an update or an edit. */
  getContainerUpdate(hostId: string, jobId: string, signal?: AbortSignal) {
    return dockerHostRequest(hostId, `container-updates/${encodePathSegment(jobId)}`, containerUpdateSchema, { signal })
  },

  removePlatformContainer(hostId: string, id: string, force = false) {
    const query = new URLSearchParams({ force: String(force) })
    return dockerHostRequest(hostId, `containers/${encodePathSegment(id)}?${query.toString()}`, dockerRemovalSchema, {
      method: 'DELETE'
    })
  }
}
