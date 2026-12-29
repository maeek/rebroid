import 'server-only'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { readVisibleContainerWorkspaces, readVisibleVirtualMachines } from './workflow-device-options'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'

/**
 * What the activity log keeps about a machine that is not a device, so that an entry can name and link it. The change
 * was made already, so a failed read only leaves the name out. A run says which container had the name.
 */
export const targetAuditDetails = async (
  user: Parameters<typeof readVisibleVirtualMachines>[0],
  target: WorkflowTargetRef,
  containerId?: string
) => {
  if (target.kind === 'device') return undefined
  if (target.kind === 'container') {
    const { kind, name, id = containerId } = target
    return { targetKind: kind, targetDeviceId: name, targetName: name, targetContainerId: id }
  }
  if (target.kind === 'container-workspace') {
    const { kind, id } = target
    const workspaces = await readVisibleContainerWorkspaces(user)
    return { targetKind: kind, targetDeviceId: id, targetName: workspaces?.find(item => item.id === id)?.name }
  }
  const { hostId, uuid } = target
  const visible = await readVisibleVirtualMachines(user)
  const machine = visible?.machines.find(item => item.hostId === hostId && item.uuid === uuid)
  return {
    targetKind: target.kind,
    targetHostId: hostId,
    targetDeviceId: uuid,
    targetName: machine && virtualMachineName(machine)
  }
}
