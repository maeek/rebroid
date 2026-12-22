import 'server-only'
import { hasPermission, type PermissionMap } from '@/shared/permissions/permissions'
import { listApplicationNames } from '../applications/application-gallery-query'
import { externalDeviceClient } from '../external-devices/client'
import { externalDevicesConfigured } from '../external-devices/configured'
import { readWhileOn } from '../features'
import type { WorkflowDeviceName } from '@/shared/contracts/automation'

type WorkflowUser = Parameters<typeof listApplicationNames>[0] & { permissions: PermissionMap }

const externalDevicesOn = () =>
  readWhileOn('feature.android', async () => (await externalDeviceClient.availability()).enabled, false)

export const listExternalWorkflowDevices = async (user: WorkflowUser, includeDisabled = false) => {
  if (!externalDevicesConfigured() || !hasPermission(user.permissions, 'devices:use-external')) return []
  if (!includeDisabled && !(await externalDevicesOn())) return []
  const devices = await externalDeviceClient.list({ userId: user.ownerUserId, administrator: user.isPlatformAdmin })
  return devices.filter(device => device.ownerUserId === user.ownerUserId)
}

export const listWorkflowDeviceNames = async (user: WorkflowUser): Promise<WorkflowDeviceName[]> => {
  const [managed, external] = await Promise.all([listApplicationNames(user), listExternalWorkflowDevices(user)])
  return [
    ...managed.map(app => ({ ...app, kind: 'managed' as const })),
    ...external.map(({ id, name }) => ({ id, name, kind: 'external' as const }))
  ]
}
