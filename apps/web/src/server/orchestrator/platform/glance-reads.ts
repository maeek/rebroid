import 'server-only'
import { parseActionInput } from '@/server/actions/validated-action'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import {
  readContainerInspect,
  readImageInspect,
  readNetworkInspect,
  readVolumeInspect
} from '@/shared/model/platform/docker-inspect'
import { platformResourceTarget } from './action-input'
import { orchestratorPlatformClient as client } from './client'
import { askDockerHost } from './docker-hosts'
import type { DockerResourceRef } from '@/shared/contracts/platform'
import type {
  ContainerGlance,
  GlanceContainer,
  ImageGlance,
  NetworkGlance,
  VolumeGlance
} from '@/shared/contracts/platform-glance'
import type { DockerListedContainer } from '@rebroid/core/contracts/docker'

/** How many containers of a volume are asked where they mount it. */
const mountsRead = 5

/** One resource for an administrator, cut down to what the panel beside a list shows. */
const glance =
  <Glance>(read: (hostId: string, id: string) => Promise<Glance>) =>
  async (target: DockerResourceRef): Promise<Glance> => {
    const { hostId, id } = parseActionInput(platformResourceTarget, target)
    await requireActingAdmin('api')
    return askDockerHost(hostId, () => read(hostId, id))
  }

const glanceContainer = ({ id, shortId, names, state }: DockerListedContainer): GlanceContainer => ({
  id,
  name: names[0] ?? shortId,
  state
})

export const readContainerGlance = glance(async (hostId, id): Promise<ContainerGlance> => {
  const inspect = readContainerInspect((await client.getPlatformContainer(hostId, id)).inspect)
  const { health } = inspect
  return {
    startedAt: inspect.startedAt,
    finishedAt: inspect.finishedAt,
    exitCode: inspect.exitCode,
    outOfMemory: inspect.outOfMemory,
    error: inspect.error,
    restartPolicy: inspect.restartPolicy,
    restartCount: inspect.restartCount,
    cpuLimit: inspect.cpuLimit,
    memoryLimitBytes: inspect.memoryLimitBytes,
    networkMode: inspect.networkMode,
    health: health && { status: health.status, failingStreak: health.failingStreak, retries: health.retries },
    endpoints: inspect.endpoints.map(({ network, ipAddress, ipv6Address }) => ({ network, ipAddress, ipv6Address })),
    mounts: inspect.mounts.map(({ type, source, destination, writable, anonymous }) => ({
      type,
      source,
      destination,
      writable,
      anonymous
    }))
  }
})

export const readImageGlance = glance(async (hostId, id): Promise<ImageGlance> => {
  const details = await client.getPlatformImage(hostId, id)
  const inspect = readImageInspect(details.inspect)
  return {
    os: inspect.os,
    architecture: inspect.architecture,
    layers: inspect.layers,
    user: inspect.user,
    workingDir: inspect.workingDir,
    entrypoint: inspect.entrypoint,
    command: inspect.command,
    exposedPorts: inspect.exposedPorts,
    volumes: inspect.volumes,
    variableCount: inspect.env.length,
    containers: details.relatedContainers.map(glanceContainer)
  }
})

export const readNetworkGlance = glance(async (hostId, id): Promise<NetworkGlance> => {
  const details = await client.getPlatformNetwork(hostId, id)
  const inspect = readNetworkInspect(details.inspect)
  const betweenContainers = inspect.options['com.docker.network.bridge.enable_icc']
  const addresses = new Map(
    inspect.endpoints.map(endpoint => [endpoint.id, endpoint.ipv4Address ?? endpoint.ipv6Address])
  )
  return {
    ipv6: inspect.enableIpv6,
    ipRanges: inspect.ipRanges,
    interContainer: betweenContainers === undefined ? null : betweenContainers !== 'false',
    containers: details.relatedContainers.map(container => ({
      ...glanceContainer(container),
      address: addresses.get(container.id) ?? null
    }))
  }
})

export const readVolumeGlance = glance(async (hostId, name): Promise<VolumeGlance> => {
  const details = await client.getPlatformVolume(hostId, name)
  const mountsOf = async (containerId: string) => {
    const { inspect } = await client.getPlatformContainer(hostId, containerId)
    return readContainerInspect(inspect)
      .mounts.filter(mount => mount.type === 'volume' && mount.source === name)
      .map(({ destination, writable }) => ({ destination, writable }))
  }
  return {
    mountpoint: readVolumeInspect(details.inspect).mountpoint,
    containers: await Promise.all(
      details.relatedContainers.map(async (container, index) => ({
        ...glanceContainer(container),
        mounts: index < mountsRead ? await mountsOf(container.id).catch(() => null) : null
      }))
    )
  }
})
