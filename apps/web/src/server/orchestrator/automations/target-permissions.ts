import { machineTypeIssue, machineTypeTargets } from '@rebroid/core/automation/machine-types'
import {
  administratorOnlyTargets,
  targetCapabilities,
  targetCapabilityPermissions,
  workflowTargetKinds,
  type TargetCapability,
  type WorkflowTargetKind
} from '@rebroid/core/automation/target-capabilities'
import { machineTypeOf } from '@rebroid/core/automation/workflow-inputs'
import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { dockerOpenTerminal, hasDockerTerminalPrivilege } from '@/shared/permissions/docker-terminal'
import { hasPermission } from '@/shared/permissions/permissions'
import { mayUseTargetKind, type WorkflowAccount } from '@/shared/permissions/workflows'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type { AutomationDefinition } from '@rebroid/core/automation/definition'

type CommandNeeds = Pick<AutomationCommand, 'uses' | 'needs'>

const targetNouns: Record<WorkflowTargetKind, string> = {
  device: 'a device',
  'virtual-machine': 'a virtual machine',
  container: 'a container'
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

/** An account that acts now. An API token acts for an administrator without being one at the keyboard. */
type ActingAccount = WorkflowAccount & { tokenId?: string }

/**
 * Checks the account itself for a kind that only administrators may use, before any step is looked at: a workflow
 * without commands needs it too.
 */
export const assertMayUseKind = (account: ActingAccount, kind: WorkflowTargetKind) => {
  if (!administratorOnlyTargets.includes(kind)) return
  if (!mayUseTargetKind(account, kind)) {
    throw new PublicActionError('Only administrators can use workflows for Docker containers.', {
      code: 'forbidden',
      status: 403
    })
  }
  if (account.tokenId !== undefined) {
    throw new PublicActionError('The API cannot change or run workflows for Docker containers.', {
      code: 'forbidden',
      status: 403
    })
  }
}

const isOffered = (kind: WorkflowTargetKind, need: string): need is TargetCapability =>
  targetCapabilities[kind].some(capability => capability === need)

/** Whether a machine of this kind has what the command uses. */
export const runsOnKind = (kind: WorkflowTargetKind, { needs }: Pick<CommandNeeds, 'needs'>) =>
  needs.every(need => isOffered(kind, need))

/** Whether the account may use what the command needs on this kind. False when the kind lacks it. */
export const mayRunOnKind = (
  account: WorkflowAccount,
  kind: WorkflowTargetKind,
  { needs }: Pick<CommandNeeds, 'needs'>
) =>
  mayUseTargetKind(account, kind) &&
  needs.every(need => {
    if (!isOffered(kind, need)) return false
    if (need === 'exec' && !hasDockerTerminalPrivilege(account, dockerOpenTerminal)) return false
    const permission = targetCapabilityPermissions[kind][need]
    return !permission || hasPermission(account.permissions, permission)
  })

/** Whether the account may use a command that belongs to no workflow yet: on at least one kind that can run it. */
export const mayRunOnSomeKind = (account: WorkflowAccount, command: Pick<CommandNeeds, 'needs'>) =>
  workflowTargetKinds.some(kind => mayRunOnKind(account, kind, command))

/** Refuses a command that the kind lacks, or that the account may not use there. */
export const assertMayRunOnKind = (account: WorkflowAccount, kind: WorkflowTargetKind, command: CommandNeeds) => {
  if (!runsOnKind(kind, command)) {
    throw new PublicActionError(`Command "${command.uses}" cannot run on ${targetNouns[kind]}.`, { code: 'validation' })
  }
  if (!mayRunOnKind(account, kind, command)) {
    throw new PublicActionError(`You do not have permission to run "${command.uses}" on ${targetNouns[kind]}.`, {
      code: 'forbidden',
      status: 403
    })
  }
}
