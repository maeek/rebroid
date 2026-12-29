import { containerProject } from '@/shared/model/platform/container-status'
import { dockerRowId } from '@/shared/model/platform/docker-host'
import { parsePlatformInventorySort, type PlatformInventoryResource } from '@/shared/model/platform-inventory-sort'
import { imageDisplayName } from '@/shared/model/runtime-image/image-display-name'
import { imageUsage } from '@/shared/model/runtime-image/image-usage'
import { resolvePlatformImageRuntimeMetadata } from '@/shared/model/runtime-image/runtime-image-metadata'
import type {
  DockerHostsRead,
  OnDockerHost,
  PlatformContainer,
  PlatformContainersGridResult,
  PlatformContainersGridQuery,
  PlatformImagesGridResult,
  PlatformImagesGridQuery,
  PlatformInventoryImage,
  PlatformNetwork,
  PlatformNetworksGridResult,
  PlatformNetworksGridQuery,
  PlatformVolume,
  PlatformVolumesGridQuery,
  PlatformVolumesGridResult
} from '@/shared/contracts/platform'

/** The part of a grid that comes from its rows. The reader of the hosts adds the hosts. */
type FromRows<Result extends DockerHostsRead> = Omit<Result, keyof DockerHostsRead>

/** Sorts by the requested fields, then by `identity` so equal rows keep a stable order. */
const sortInventory = <T>(
  items: T[],
  sort: string | undefined,
  resource: PlatformInventoryResource,
  compareField: (field: string, left: T, right: T) => number,
  priority: ((left: T, right: T) => number) | undefined,
  identity: (item: T) => string
) => {
  const sorting = parsePlatformInventorySort(resource, sort)
  return items.toSorted((left, right) => {
    const rank = priority?.(left, right)
    if (rank) return rank
    for (const { id, desc } of sorting) {
      const order = compareField(id, left, right)
      if (order) return desc ? -order : order
    }
    return identity(left).localeCompare(identity(right))
  })
}

const numericCollator = new Intl.Collator(undefined, { numeric: true })

const uniqueValues = (values: Array<string | null | undefined>) =>
  Array.from(new Set(values.filter((value): value is string => Boolean(value)))).toSorted(numericCollator.compare)

const containerName = (container: PlatformContainer) => container.names[0] ?? container.shortId

const compareContainers = (field: string, left: PlatformContainer, right: PlatformContainer) => {
  if (field === 'name') return containerName(left).localeCompare(containerName(right))
  if (field === 'state') return left.state.localeCompare(right.state)
  if (field === 'project') {
    // Containers of no project come after those of any.
    const [leftProject, rightProject] = [containerProject(left), containerProject(right)]
    if (leftProject === null || rightProject === null)
      return Number(leftProject === null) - Number(rightProject === null)
    return numericCollator.compare(leftProject, rightProject)
  }
  if (field === 'image') return left.image.localeCompare(right.image)
  if (field === 'update') return (left.update ?? 'unknown').localeCompare(right.update ?? 'unknown')
  if (field === 'applicationId') {
    return (left.applicationName ?? left.applicationId ?? '').localeCompare(
      right.applicationName ?? right.applicationId ?? ''
    )
  }
  return 0
}

const containerPriority = (left: PlatformContainer, right: PlatformContainer) =>
  Number(right.orphaned) - Number(left.orphaned)

export const platformContainersGridResult = (
  containers: OnDockerHost<PlatformContainer>[],
  query: PlatformContainersGridQuery = {}
): FromRows<PlatformContainersGridResult> => {
  const search = query.q?.trim().toLowerCase()
  const orphanedCount = containers.filter(container => container.orphaned).length
  const filtered = containers.filter(container => {
    if (query.host && container.hostId !== query.host) return false
    if (query.ownership === 'managed' && !container.managed) return false
    if (query.state && container.state !== query.state) return false
    if (query.project && containerProject(container) !== query.project) return false
    if (query.application && container.applicationId !== query.application) return false
    if (query.image && container.image !== query.image) return false
    if (query.network && !container.networks.includes(query.network)) return false
    if (query.update && container.update !== query.update) return false
    if (!search) return true
    return [
      container.id,
      container.shortId,
      ...container.names,
      container.image,
      container.imageId,
      container.command,
      container.state,
      container.status,
      container.orphaned ? 'orphaned' : '',
      container.applicationId ?? '',
      container.applicationName ?? '',
      container.component ?? '',
      containerProject(container) ?? '',
      ...container.networks
    ]
      .join(' ')
      .toLowerCase()
      .includes(search)
  })
  return {
    items: sortInventory(filtered, query.sort, 'containers', compareContainers, containerPriority, dockerRowId),
    orphanedCount,
    facets: {
      states: uniqueValues(containers.map(container => container.state)),
      projects: uniqueValues(containers.map(containerProject)),
      applications: uniqueValues(containers.map(container => container.applicationId)),
      applicationNames: Object.fromEntries(
        containers.flatMap(container =>
          container.applicationId && container.applicationName
            ? [[container.applicationId, container.applicationName]]
            : []
        )
      ),
      images: uniqueValues(containers.map(container => container.image)),
      networks: uniqueValues(containers.flatMap(container => container.networks)),
      updates: uniqueValues(containers.map(container => container.update ?? null))
    }
  }
}

const compareImages = (field: string, left: PlatformInventoryImage, right: PlatformInventoryImage) => {
  if (field === 'name') return imageDisplayName(left).localeCompare(imageDisplayName(right))
  if (field === 'sizeBytes') return left.sizeBytes - right.sizeBytes
  if (field === 'createdAt') return Date.parse(left.createdAt) - Date.parse(right.createdAt)
  if (field !== 'containers') return 0
  return left.applications.length - right.applications.length || left.containers - right.containers
}

export const platformImagesGridResult = (
  images: OnDockerHost<PlatformInventoryImage>[],
  query: PlatformImagesGridQuery = {}
): FromRows<PlatformImagesGridResult> => {
  const search = query.q?.trim().toLowerCase()
  const imageDetails = images.map(image => ({ image, metadata: resolvePlatformImageRuntimeMetadata(image).metadata }))
  const scoped = query.ownership === 'managed' ? imageDetails.filter(({ image }) => image.managed) : imageDetails
  const structured = scoped
    .filter(({ image, metadata }) => {
      if (query.host && image.hostId !== query.host) return false
      if (query.usage && query.usage !== 'all' && imageUsage(image) !== query.usage) return false
      if (query.runtimeKind && query.runtimeKind !== 'all' && metadata.runtimeKind !== query.runtimeKind) return false
      if (query.androidVersion && metadata.androidVersion !== query.androidVersion) return false
      if (query.architecture && metadata.architecture !== query.architecture) return false
      if (query.gmsMode && query.gmsMode !== 'all' && metadata.gmsMode !== query.gmsMode) return false
      return true
    })
    .map(({ image }) => image)
  const filtered = search
    ? structured.filter(image =>
        [
          image.id,
          image.shortId,
          imageDisplayName(image),
          ...image.repoTags,
          ...image.repoDigests,
          String(image.sizeBytes),
          String(image.containers),
          ...image.applications.map(application => application.name)
        ]
          .join(' ')
          .toLowerCase()
          .includes(search)
      )
    : structured
  return {
    items: sortInventory(filtered, query.sort, 'images', compareImages, undefined, dockerRowId),
    facets: {
      androidVersions: uniqueValues(imageDetails.map(({ metadata }) => metadata.androidVersion)),
      architectures: uniqueValues(imageDetails.map(({ metadata }) => metadata.architecture))
    }
  }
}

const compareNetworks = (field: string, left: PlatformNetwork, right: PlatformNetwork) => {
  if (field === 'name' || field === 'driver' || field === 'scope') return left[field].localeCompare(right[field])
  return field === 'containers' ? left.containers.length - right.containers.length : 0
}

export const platformNetworksGridResult = (
  networks: OnDockerHost<PlatformNetwork>[],
  query: PlatformNetworksGridQuery = {}
): FromRows<PlatformNetworksGridResult> => {
  const search = query.q?.trim().toLowerCase()
  const scoped = query.ownership === 'managed' ? networks.filter(network => network.managed) : networks
  const structured = scoped.filter(network => {
    if (query.host && network.hostId !== query.host) return false
    if (query.driver && network.driver !== query.driver) return false
    if (query.dockerScope && network.scope !== query.dockerScope) return false
    if (query.trait === 'internal' && !network.internal) return false
    if (query.trait === 'attachable' && !network.attachable) return false
    if (query.trait === 'ingress' && !network.ingress) return false
    if (query.attachment === 'attached' && network.containers.length === 0) return false
    if (query.attachment === 'unattached' && network.containers.length > 0) return false
    return true
  })
  const filtered = search
    ? structured.filter(network =>
        [
          network.id,
          network.shortId,
          network.name,
          network.driver,
          network.scope,
          ...network.subnets,
          ...network.gateways,
          ...network.containers
        ]
          .join(' ')
          .toLowerCase()
          .includes(search)
      )
    : structured
  return {
    items: sortInventory(
      filtered,
      query.sort,
      'networks',
      compareNetworks,
      (left, right) => Number(right.managed) - Number(left.managed),
      dockerRowId
    ),
    facets: {
      drivers: uniqueValues(networks.map(network => network.driver)),
      scopes: uniqueValues(networks.map(network => network.scope))
    }
  }
}

const volumeDeviceName = (volume: PlatformVolume) => volume.applicationName ?? volume.applicationId ?? ''

const compareVolumes = (field: string, left: PlatformVolume, right: PlatformVolume) => {
  if (field === 'name' || field === 'driver') return left[field].localeCompare(right[field])
  if (field === 'applicationId') return volumeDeviceName(left).localeCompare(volumeDeviceName(right))
  if (field === 'createdAt') return Date.parse(left.createdAt ?? '') - Date.parse(right.createdAt ?? '') || 0
  if (field === 'sizeBytes') return (left.size.bytes ?? 0) - (right.size.bytes ?? 0)
  return field === 'containers' ? left.containers.length - right.containers.length : 0
}

export const platformVolumesGridResult = (
  volumes: OnDockerHost<PlatformVolume>[],
  query: PlatformVolumesGridQuery = {}
): FromRows<PlatformVolumesGridResult> => {
  const search = query.q?.trim().toLowerCase()
  const scoped = query.ownership === 'managed' ? volumes.filter(volume => volume.managed) : volumes
  const orphaned = scoped.filter(volume => volume.orphaned)
  const filtered = scoped.filter(volume => {
    if (query.host && volume.hostId !== query.host) return false
    if (query.driver && volume.driver !== query.driver) return false
    if (query.application && volume.applicationId !== query.application) return false
    if (query.deviceStatus === 'removed' && !volume.orphaned) return false
    if (query.attachment === 'attached' && volume.containers.length === 0) return false
    if (query.attachment === 'unattached' && volume.containers.length > 0) return false
    if (!search) return true
    return [
      volume.name,
      volume.driver,
      volume.applicationId ?? '',
      volume.applicationName ?? '',
      volume.profile ?? '',
      ...volume.containers.flatMap(container => [container.id, container.name])
    ]
      .join(' ')
      .toLowerCase()
      .includes(search)
  })
  const sortsBySize = parsePlatformInventorySort('volumes', query.sort).some(({ id }) => id === 'sizeBytes')
  return {
    items: sortInventory(
      filtered,
      query.sort,
      'volumes',
      compareVolumes,
      // Unmeasured volumes have no size to rank, so they follow the measured ones either way.
      (left, right) => (sortsBySize ? Number(left.size.bytes === null) - Number(right.size.bytes === null) : 0),
      ({ hostId, name }) => dockerRowId({ hostId, id: name })
    ),
    summary: {
      orphanedCount: orphaned.length,
      orphanedBytes: orphaned.reduce((total, volume) => total + (volume.size.bytes ?? 0), 0),
      measuringCount: volumes.filter(volume => volume.size.state === 'measuring').length
    },
    facets: {
      drivers: uniqueValues(volumes.map(volume => volume.driver)),
      applications: uniqueValues(volumes.map(volume => volume.applicationId)),
      applicationNames: Object.fromEntries(
        volumes.flatMap(volume =>
          volume.applicationId && volume.applicationName ? [[volume.applicationId, volume.applicationName]] : []
        )
      )
    }
  }
}
