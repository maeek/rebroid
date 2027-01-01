import 'server-only'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { orchestratorAppCatalogClient } from '../applications/catalog-client'
import { readWhileOn } from '../features'

type ApplicationResource = { applicationId: string | null; applicationName?: string | null }

/** Device names by ID for an administrator; none when the catalog cannot be read. */
export const readApplicationNames = async () => {
  await requireActingAdmin()
  // One lightweight stored-state lookup for the whole inventory, never one request per row.
  const applications = await readWhileOn(
    'feature.android',
    () => orchestratorAppCatalogClient.listApplicationSummaries().catch(() => []),
    []
  )
  return new Map(applications.map(app => [app.id, app.name]))
}

/** Adds device names to containers or volumes that carry a device ID. */
export const withApplicationNames = <T extends ApplicationResource>(
  resources: T[],
  names: ReadonlyMap<string, string>
): T[] =>
  resources.map(resource => ({
    ...resource,
    applicationName: resource.applicationId ? (names.get(resource.applicationId) ?? null) : null
  }))

/** Adds device names to containers that carry a device ID. The devices are all on Rebroid's own host. */
export const resolveContainerApplicationNames = async <T extends ApplicationResource>(
  hostId: string,
  containers: T[]
): Promise<T[]> => {
  await requireActingAdmin()
  if (!isLocalDockerHost(hostId) || !containers.some(container => container.applicationId)) return containers
  return withApplicationNames(containers, await readApplicationNames())
}
