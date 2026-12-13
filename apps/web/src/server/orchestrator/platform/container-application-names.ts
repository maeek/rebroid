import 'server-only'
import { requireAdmin } from '@/server/auth/authorization'
import { orchestratorAppCatalogClient } from '../applications/catalog-client'

type ApplicationResource = { applicationId: string | null; applicationName?: string | null }

/** Adds device names to containers or volumes that carry a device ID. */
export const resolveContainerApplicationNames = async <T extends ApplicationResource>(
  containers: T[]
): Promise<T[]> => {
  await requireAdmin()
  if (!containers.some(container => container.applicationId)) return containers
  // One lightweight stored-state lookup for the whole inventory, never one request per row.
  const applications = await orchestratorAppCatalogClient.listApplicationSummaries().catch(() => [])
  const names = new Map(applications.map(app => [app.id, app.name]))
  return containers.map(container => ({
    ...container,
    applicationName: container.applicationId ? (names.get(container.applicationId) ?? null) : null
  }))
}
