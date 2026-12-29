import { containerProject } from '@/shared/model/platform/container-status'
import { dockerRowId, isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { parsePlatformInventorySort, type PlatformInventoryResource } from '@/shared/model/platform-inventory-sort'
import { imageCreatedAt } from '@/shared/model/runtime-image/image-created-at'
import { imageDisplayName } from '@/shared/model/runtime-image/image-display-name'
import { imageUsage } from '@/shared/model/runtime-image/image-usage'
import { androidImageRuntime } from '@/shared/model/runtime-image/runtime-image-metadata'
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

/**
 * Puts the rows without a value for the first requested field after all the others, whichever way the rest is sorted.
 * `isUnknown` is asked about that field.
 */
const unknownLast =
  <T>(resource: PlatformInventoryResource, sort: string | undefined, isUnknown: (field: string, item: T) => boolean) =>
  (left: T, right: T) => {
    const field = parsePlatformInventorySort(resource, sort)[0]?.id ?? ''
    return Number(isUnknown(field, left)) - Number(isUnknown(field, right))
  }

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

/** Some engines write the kind of the digest before an id only in some places. */
const bareImageId = (id: string) => id.replace(/^sha256:/, '')

/** What needs something done comes first. */
const updateOrder = ['available', 'failed', null, 'current', 'local'] as const
const updateRank = (update: PlatformInventoryImage['update'] | undefined) => updateOrder.indexOf(update ?? null)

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
  if (field === 'update') return updateRank(left.update) - updateRank(right.update)
  if (field === 'cpu') return (left.usage?.cpuPercent ?? 0) - (right.usage?.cpuPercent ?? 0)
  if (field === 'memory') return (left.usage?.memoryBytes ?? 0) - (right.usage?.memoryBytes ?? 0)
  if (field === 'applicationId') {
    return (left.applicationName ?? left.applicationId ?? '').localeCompare(
      right.applicationName ?? right.applicationId ?? ''
    )
  }
  return 0
}

const lacksContainerValue = (field: string, { usage }: PlatformContainer) =>
  (field === 'cpu' && (usage?.cpuPercent ?? null) === null) || (field === 'memory' && !usage)

/** What nobody can pull again has no state, and is not one that somebody still has to check. */
const updateState = ({ update, updateReference }: Pick<PlatformContainer, 'update' | 'updateReference'>) => {
  if (update) return update
  return updateReference ? 'unchecked' : null
}

export const platformContainersGridResult = (
  containers: OnDockerHost<PlatformContainer>[],
  query: PlatformContainersGridQuery = {}
): FromRows<PlatformContainersGridResult> => {
  const search = query.q?.trim().toLowerCase()
  const orphanedCount = containers.filter(container => container.orphaned).length
  const imageId = query.image && bareImageId(query.image)
  const byUsage = unknownLast('containers', query.sort, lacksContainerValue)
  const filtered = containers.filter(container => {
    if (query.host && container.hostId !== query.host) return false
    if (query.ownership === 'managed' && !container.managed) return false
    if (query.state && container.state !== query.state) return false
    if (query.project && containerProject(container) !== query.project) return false
    if (query.application && container.applicationId !== query.application) return false
    if (query.image && container.image !== query.image && bareImageId(container.imageId) !== imageId) return false
    if (query.network && !container.networks.includes(query.network)) return false
    if (query.update && updateState(container) !== query.update) return false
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
    items: sortInventory(
      filtered,
      query.sort,
      'containers',
      compareContainers,
      (left, right) => Number(right.orphaned) - Number(left.orphaned) || byUsage(left, right),
      dockerRowId
    ),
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
      updates: uniqueValues(containers.map(updateState))
    }
  }
}

const compareImages = (field: string, left: PlatformInventoryImage, right: PlatformInventoryImage) => {
  if (field === 'name') return imageDisplayName(left).localeCompare(imageDisplayName(right))
  if (field === 'status') return updateRank(left.update) - updateRank(right.update)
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
  const imageDetails = images.map(image => ({
    image,
    // Devices run on Rebroid's own host, so only there does it matter what Android an image holds.
    android: isLocalDockerHost(image.hostId) ? (androidImageRuntime(image)?.metadata ?? null) : null
  }))
  const scoped = query.ownership === 'managed' ? imageDetails.filter(({ image }) => image.managed) : imageDetails
  const structured = scoped
    .filter(({ image, android }) => {
      if (query.host && image.hostId !== query.host) return false
      if (query.usage && query.usage !== 'all' && imageUsage(image) !== query.usage) return false
      if (query.status && updateState(image) !== query.status) return false
      if (query.runtimeKind && query.runtimeKind !== 'all' && (android?.runtimeKind ?? 'generic') !== query.runtimeKind)
        return false
      if (query.androidVersion && android?.androidVersion !== query.androidVersion) return false
      if (query.architecture && android?.architecture !== query.architecture) return false
      if (query.gmsMode && query.gmsMode !== 'all' && android?.gmsMode !== query.gmsMode) return false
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
    items: sortInventory(
      filtered,
      query.sort,
      'images',
      compareImages,
      unknownLast('images', query.sort, (field, image) => field === 'createdAt' && imageCreatedAt(image) === null),
      dockerRowId
    ),
    facets: {
      android: imageDetails.some(({ android }) => android !== null),
      androidVersions: uniqueValues(imageDetails.map(({ android }) => android?.androidVersion)),
      architectures: uniqueValues(imageDetails.map(({ android }) => android?.architecture))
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
  return {
    items: sortInventory(
      filtered,
      query.sort,
      'volumes',
      compareVolumes,
      // Unmeasured volumes have no size to rank.
      unknownLast('volumes', query.sort, (field, volume) => field === 'sizeBytes' && volume.size.bytes === null),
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
