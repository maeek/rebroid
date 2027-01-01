import 'server-only'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { orchestratorPlatformClient } from './client'
import {
  readApplicationNames,
  resolveContainerApplicationNames,
  withApplicationNames
} from './container-application-names'
import { readDockerHosts } from './docker-hosts'
import type {
  DockerInventory,
  PlatformContainer,
  PlatformInventoryImage,
  PlatformNetwork,
  PlatformVolume
} from '@/shared/contracts/platform'

// Everything that each host lists, for an administrator. Docker has no pages for it, the orchestrator keeps it in
// memory, and the browser filters and sorts it (`platform-grid-utils`), so nothing here takes a query.

export const readPlatformContainers = async (): Promise<DockerInventory<PlatformContainer>> => {
  await requireActingAdmin()
  return readDockerHosts(async (hostId, signal) =>
    resolveContainerApplicationNames(hostId, await orchestratorPlatformClient.listPlatformContainers(hostId, signal))
  )
}

export const readPlatformImages = async (): Promise<DockerInventory<PlatformInventoryImage>> => {
  await requireActingAdmin()
  return readDockerHosts(orchestratorPlatformClient.listPlatformImages)
}

export const readPlatformNetworks = async (): Promise<DockerInventory<PlatformNetwork>> => {
  await requireActingAdmin()
  return readDockerHosts(orchestratorPlatformClient.listPlatformNetworks)
}

/** Names the devices of the volumes on Rebroid's own host. No other host holds one. */
const readHostVolumes = async (hostId: string, signal?: AbortSignal): Promise<PlatformVolume[]> => {
  if (!isLocalDockerHost(hostId)) return orchestratorPlatformClient.listPlatformVolumes(hostId, signal)
  // Device names come from a second orchestrator request; read both at once instead of one after the other.
  const [volumes, names] = await Promise.all([
    orchestratorPlatformClient.listPlatformVolumes(hostId, signal),
    readApplicationNames()
  ])
  return withApplicationNames(volumes, names)
}

/** With the sizes that were measured last. Never measures. */
export const readPlatformVolumes = async ({
  response,
  signal
}: { response?: 'api'; signal?: AbortSignal } = {}): Promise<DockerInventory<PlatformVolume>> => {
  await requireActingAdmin(response)
  return readDockerHosts(readHostVolumes, signal)
}
