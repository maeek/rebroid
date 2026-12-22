import 'server-only'
import { hasPermission, type PermissionMap } from '@/shared/permissions/permissions'
import { listApplicationNames } from '../applications/application-gallery-query'
import { externalDeviceClient } from '../external-devices/client'
import { externalDevicesConfigured } from '../external-devices/configured'
import { readWhileOn } from '../features'
import type { WorkflowDeviceName } from '@/shared/contracts/automation'
import type { MachineKindId } from '@/shared/model/machines/machine-kinds'

type WorkflowUser = Parameters<typeof listApplicationNames>[0] & { permissions: PermissionMap }

const externalDevicesOn = () =>
  readWhileOn('feature.android', async () => (await externalDeviceClient.availability()).enabled, false)

export const listExternalWorkflowDevices = async (user: WorkflowUser, includeDisabled = false) => {
  if (!externalDevicesConfigured() || !hasPermission(user.permissions, 'devices:use-external')) return []
  if (!includeDisabled && !(await externalDevicesOn())) return []
  const devices = await externalDeviceClient.list({ userId: user.ownerUserId, administrator: user.isPlatformAdmin })
  return devices.filter(device => device.ownerUserId === user.ownerUserId)
}

/** Null for a kind that workflows cannot run on. */
const deviceNames: Record<MachineKindId, ((user: WorkflowUser) => Promise<WorkflowDeviceName[]>) | null> = {
  android: async user => (await listApplicationNames(user)).map(app => ({ ...app, kind: 'managed' })),
  external: async user =>
    (await listExternalWorkflowDevices(user)).map(({ id, name }) => ({ id, name, kind: 'external' })),
  'virtual-machine': null
}

export const listWorkflowDeviceNames = async (user: WorkflowUser) =>
  (await Promise.all(Object.values(deviceNames).flatMap(read => read?.(user) ?? []))).flat()
