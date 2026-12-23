import 'server-only'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { readVisibleVirtualMachines } from './workflow-device-options'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'

/**
 * What the activity log keeps about a virtual machine, so that an entry can name and link it. The change was made
 * already, so a failed read only leaves the name out.
 */
export const virtualMachineAuditDetails = async (
  user: Parameters<typeof readVisibleVirtualMachines>[0],
  target: WorkflowTargetRef
) => {
  if (target.kind !== 'virtual-machine') return undefined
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
