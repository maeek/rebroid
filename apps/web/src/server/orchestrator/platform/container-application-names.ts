import 'server-only'
import { requireAdmin } from '@/server/auth/authorization'
import { orchestratorAppCatalogClient } from '../applications/catalog-client'
import { readWhileOn } from '../features'

type ApplicationResource = { applicationId: string | null; applicationName?: string | null }

/** Device names by ID for an administrator; none when the catalog cannot be read. */
export const readApplicationNames = async () => {
  await requireAdmin()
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

/** Adds device names to containers or volumes that carry a device ID. */
export const resolveContainerApplicationNames = async <T extends ApplicationResource>(
  containers: T[]
): Promise<T[]> => {
  await requireAdmin()
  if (!containers.some(container => container.applicationId)) return containers
  return withApplicationNames(containers, await readApplicationNames())
}
