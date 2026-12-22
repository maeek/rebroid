import {
  targetCapabilities,
  targetCapabilityPermissions,
  type TargetCapability,
  type WorkflowTargetKind
} from '@rebroid/core/automation/target-capabilities'
import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { hasPermission, type PermissionId } from '@/shared/permissions/permissions'
import type { AutomationCommand } from '@/shared/contracts/automation'

type Permissions = Parameters<typeof hasPermission>[0]
type CommandNeeds = Pick<AutomationCommand, 'uses' | 'needs'>

/** What every run on this kind of target needs, whatever its steps do. */
const targetPermissions: Record<WorkflowTargetKind, readonly PermissionId[]> = {
  device: [],
  'virtual-machine': ['virtual-machines:view']
}

const isOffered = (kind: WorkflowTargetKind, need: string): need is TargetCapability =>
  targetCapabilities[kind].some(capability => capability === need)

/** Whether a machine of this kind has what the command uses. */
export const runsOnKind = (kind: WorkflowTargetKind, { needs }: Pick<CommandNeeds, 'needs'>) =>
  needs.every(need => isOffered(kind, need))

/** Whether the account may use what the command needs on this kind. False when the kind lacks it. */
const mayRunOnKind = (permissions: Permissions, kind: WorkflowTargetKind, { needs }: Pick<CommandNeeds, 'needs'>) => {
  const required = [...targetPermissions[kind]]
  for (const need of needs) {
    if (!isOffered(kind, need)) return false
    const permission = targetCapabilityPermissions[kind][need]
    if (permission) required.push(permission)
  }
  return required.every(permission => hasPermission(permissions, permission))
}

/**
 * Whether the account may use a command while no target is known, as when a workflow is saved: on at least one
 * kind that can run it. The run then checks the kind it has.
 */
export const mayRunOnSomeKind = (permissions: Permissions, command: Pick<CommandNeeds, 'needs'>) =>
  (Object.keys(targetCapabilities) as WorkflowTargetKind[]).some(kind => mayRunOnKind(permissions, kind, command))

export const assertMayRunOnVirtualMachine = (permissions: Permissions, command: CommandNeeds) => {
  if (!runsOnKind('virtual-machine', command)) {
    throw new PublicActionError(`Command "${command.uses}" cannot run on a virtual machine.`, { code: 'validation' })
  }
  if (!mayRunOnKind(permissions, 'virtual-machine', command)) {
    throw new PublicActionError(`You do not have permission to run "${command.uses}" on a virtual machine.`, {
      code: 'forbidden',
      status: 403
    })
  }
}
