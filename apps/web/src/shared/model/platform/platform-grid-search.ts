import { firstSearchParamValue } from '@/shared/model/search-params'
import type {
  PlatformContainersGridQuery,
  PlatformImagesGridQuery,
  PlatformNetworksGridQuery,
  PlatformVolumesGridQuery
} from '@/shared/contracts/platform'

const updateStates = ['available', 'current', 'failed', 'local', 'unchecked'] as const

type PlatformGridSearchParams = Record<string, string | string[] | undefined>

export const platformGridQueryFromSearchParams = (searchParams: PlatformGridSearchParams) => {
  const ownership = firstSearchParamValue(searchParams.ownership)
  const usage = firstSearchParamValue(searchParams.usage)
  const runtimeKind = firstSearchParamValue(searchParams.runtimeKind)
  const update = firstSearchParamValue(searchParams.update)
  const status = firstSearchParamValue(searchParams.status)
  const gmsMode = firstSearchParamValue(searchParams.gmsMode)
  const trait = firstSearchParamValue(searchParams.trait)
  const attachment = firstSearchParamValue(searchParams.attachment)
  const deviceStatus = firstSearchParamValue(searchParams.deviceStatus)
  return {
    q: firstSearchParamValue(searchParams.q)?.trim() || undefined,
    host: firstSearchParamValue(searchParams.host)?.trim() || undefined,
    ownership: ownership === 'managed' ? 'managed' : 'all',
    state: firstSearchParamValue(searchParams.state)?.trim() || undefined,
    project: firstSearchParamValue(searchParams.project)?.trim() || undefined,
    application: firstSearchParamValue(searchParams.application)?.trim() || undefined,
    image: firstSearchParamValue(searchParams.image)?.trim() || undefined,
    network: firstSearchParamValue(searchParams.network)?.trim() || undefined,
    update: updateStates.find(one => one === update),
    status: updateStates.find(one => one === status),
    usage: usage === 'in-use' || usage === 'unused' || usage === 'unknown' ? usage : 'all',
    runtimeKind: runtimeKind === 'redroid' || runtimeKind === 'generic' ? runtimeKind : 'all',
    androidVersion: firstSearchParamValue(searchParams.androidVersion)?.trim() || undefined,
    architecture: firstSearchParamValue(searchParams.architecture)?.trim() || undefined,
    gmsMode: gmsMode === 'none' || gmsMode === 'microg' || gmsMode === 'gapps' ? gmsMode : 'all',
    driver: firstSearchParamValue(searchParams.driver)?.trim() || undefined,
    dockerScope: firstSearchParamValue(searchParams.dockerScope)?.trim() || undefined,
    trait: trait === 'internal' || trait === 'attachable' || trait === 'ingress' ? trait : 'all',
    attachment: attachment === 'attached' || attachment === 'unattached' ? attachment : 'all',
    deviceStatus: deviceStatus === 'removed' ? deviceStatus : 'all',
    sort: firstSearchParamValue(searchParams.sort)?.trim() || undefined
  } satisfies PlatformContainersGridQuery &
    PlatformImagesGridQuery &
    PlatformNetworksGridQuery &
    PlatformVolumesGridQuery
}

export type PlatformGridQuery = ReturnType<typeof platformGridQueryFromSearchParams>

/** What the address says about a list of Docker resources next to the text that it is searched for. */
export const platformGridParams = Object.keys(platformGridQueryFromSearchParams({})).filter(name => name !== 'q')
