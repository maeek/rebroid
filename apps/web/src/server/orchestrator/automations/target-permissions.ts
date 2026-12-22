import { machineTypeIssue, machineTypeTargets } from '@rebroid/core/automation/machine-types'
import {
  targetCapabilities,
  targetCapabilityPermissions,
  type TargetCapability,
  type WorkflowTargetKind
} from '@rebroid/core/automation/target-capabilities'
import { machineTypeOf } from '@rebroid/core/automation/workflow-inputs'
import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { hasPermission, type PermissionId } from '@/shared/permissions/permissions'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type { AutomationDefinition } from '@rebroid/core/automation/definition'

type Permissions = Parameters<typeof hasPermission>[0]
type CommandNeeds = Pick<AutomationCommand, 'uses' | 'needs'>

/** What every run on this kind of target needs, whatever its steps do. */
const targetPermissions: Record<WorkflowTargetKind, readonly PermissionId[]> = {
  device: [],
  'virtual-machine': ['virtual-machines:view']
}

const targetNouns: Record<WorkflowTargetKind, string> = {
  device: 'a device',
  'virtual-machine': 'a virtual machine'
}

/** The kind of target a workflow runs on. Refuses a type that this release cannot run. */
export const targetKindOf = (definition: AutomationDefinition): WorkflowTargetKind => {
  const kind = machineTypeTargets[machineTypeOf(definition)]
  if (!kind) throw new PublicActionError('This type of workflow is not available.', { code: 'validation' })
  return kind
}

/** Refuses a workflow that is for another type of machine. */
export const assertWorkflowType = (definition: AutomationDefinition, kind: WorkflowTargetKind) => {
  const issue = machineTypeIssue(machineTypeOf(definition), { kind, noun: targetNouns[kind] })
  if (issue) throw new PublicActionError(issue, { code: 'validation' })
}

const isOffered = (kind: WorkflowTargetKind, need: string): need is TargetCapability =>
  targetCapabilities[kind].some(capability => capability === need)

/** Whether a machine of this kind has what the command uses. */
export const runsOnKind = (kind: WorkflowTargetKind, { needs }: Pick<CommandNeeds, 'needs'>) =>
  needs.every(need => isOffered(kind, need))

/** Whether the account may use what the command needs on this kind. False when the kind lacks it. */
export const mayRunOnKind = (
  permissions: Permissions,
  kind: WorkflowTargetKind,
  { needs }: Pick<CommandNeeds, 'needs'>
) => {
  const required = [...targetPermissions[kind]]
  for (const need of needs) {
    if (!isOffered(kind, need)) return false
    const permission = targetCapabilityPermissions[kind][need]
    if (permission) required.push(permission)
  }
  return required.every(permission => hasPermission(permissions, permission))
}

/** Whether the account may use a command that belongs to no workflow yet: on at least one kind that can run it. */
export const mayRunOnSomeKind = (permissions: Permissions, command: Pick<CommandNeeds, 'needs'>) =>
  (Object.keys(targetCapabilities) as WorkflowTargetKind[]).some(kind => mayRunOnKind(permissions, kind, command))

/** Refuses a command that the kind lacks, or that the account may not use there. */
export const assertMayRunOnKind = (permissions: Permissions, kind: WorkflowTargetKind, command: CommandNeeds) => {
  if (!runsOnKind(kind, command)) {
    throw new PublicActionError(`Command "${command.uses}" cannot run on ${targetNouns[kind]}.`, { code: 'validation' })
  }
  if (!mayRunOnKind(permissions, kind, command)) {
    throw new PublicActionError(`You do not have permission to run "${command.uses}" on ${targetNouns[kind]}.`, {
      code: 'forbidden',
      status: 403
    })
  }
}
