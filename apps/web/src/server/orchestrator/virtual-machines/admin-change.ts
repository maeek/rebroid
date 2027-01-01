import 'server-only'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { authorizeVirtualMachines } from './caller'

/** Authorizes a change only administrators may make. `admin` is the account its audit record names. */
export const authorizeAdminChange = async () => {
  const { caller } = await authorizeVirtualMachines('admin')
  return { caller, admin: await requireActingAdmin('api') }
}

const resourceTypes = {
  network: 'virtual_machine_network',
  pool: 'storage_pool',
  volume: 'storage_volume'
} as const

/**
 * Audits a finished change to a host's networks, pools or volumes. The orchestrator reports changes to machines
 * itself. A deleted network or pool has no name anymore, only the id its earlier records share.
 */
export const recordInventoryChange = (
  { admin }: Pick<Awaited<ReturnType<typeof authorizeAdminChange>>, 'admin'>,
  action: `${keyof typeof resourceTypes}.${string}`,
  resource: { hostId: string; id: string; name?: string },
  details?: Record<string, unknown>
) => {
  const kind = action.slice(0, action.indexOf('.')) as keyof typeof resourceTypes
  recordAuditEvent({
    actorUserId: admin.id,
    actorLabel: auditActorLabel(admin),
    category: 'virtual_machine',
    action: `virtual_machine.${action}`,
    resourceType: resourceTypes[kind],
    resourceId: `${resource.hostId}/${resource.id}`,
    resourceLabel: resource.name,
    details: { hostId: resource.hostId, ...details }
  })
}
