import { targetIdOf } from '@rebroid/core/automation/stored-target'
import 'server-only'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { readVisibleContainerWorkspaces, readVisibleVirtualMachines } from './workflow-device-options'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'

type Reader = Parameters<typeof readVisibleVirtualMachines>[0]

/** How an entry of the activity log names a machine. The log links a machine by these fields. */
export const auditedTarget = (target: WorkflowTargetRef) => ({
  targetKind: target.kind,
  ...('hostId' in target && target.hostId !== undefined && { targetHostId: target.hostId }),
  targetDeviceId: targetIdOf(target)
})

const readName = async (user: Reader, target: Exclude<WorkflowTargetRef, { kind: 'device' }>) => {
  if (target.kind === 'container') return target.name
  if (target.kind === 'container-workspace')
    return (await readVisibleContainerWorkspaces(user))?.find(({ id }) => id === target.id)?.name
  const visible = await readVisibleVirtualMachines(user)
  const machine = visible?.machines.find(({ hostId, uuid }) => hostId === target.hostId && uuid === target.uuid)
  return machine && virtualMachineName(machine)
}

/**
 * What the activity log keeps about a machine that is not a device, so that an entry can name and link it. The change
 * was made already, so a failed read only leaves the name out. A run says which container had the name. There is nothing
 * to keep for a device, which has its own field, or without a machine.
 */
export const targetAuditDetails = async (user: Reader, target: WorkflowTargetRef | undefined, containerId?: string) => {
  if (!target || target.kind === 'device') return undefined
  return {
    ...auditedTarget(target),
    targetName: await readName(user, target),
    ...(target.kind === 'container' && { targetContainerId: target.id ?? containerId })
  }
}
