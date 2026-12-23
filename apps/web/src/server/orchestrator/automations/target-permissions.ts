import { machineTypeIssue, machineTypeTargets } from '@rebroid/core/automation/machine-types'
import {
  administratorOnlyTargets,
  offersAll,
  permissionsFor,
  workflowTargetKinds,
  type WorkflowTargetKind,
  type WorkflowTargetOffer
} from '@rebroid/core/automation/target-capabilities'
import { machineTypeOf } from '@rebroid/core/automation/workflow-inputs'
import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { dockerOpenTerminal, hasDockerTerminalPrivilege } from '@/shared/permissions/docker-terminal'
import { hasPermission } from '@/shared/permissions/permissions'
import { mayUseTargetKind, type WorkflowAccount } from '@/shared/permissions/workflows'
import type { ApiTokenScope } from '@/shared/contracts/api-token'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type { AutomationDefinition } from '@rebroid/core/automation/definition'

type CommandNeeds = Pick<AutomationCommand, 'uses' | 'needs'>

const targetNouns: Record<WorkflowTargetKind, string> = {
  device: 'a device',
  'virtual-machine': 'a virtual machine',
  container: 'a container'
}

/** The kind of target a workflow runs on. */
export const targetKindOf = (definition: AutomationDefinition) => machineTypeTargets[machineTypeOf(definition)]

/** Refuses a workflow that is for another type of machine. */
export const assertWorkflowType = (definition: AutomationDefinition, kind: WorkflowTargetKind) => {
  const issue = machineTypeIssue(machineTypeOf(definition), { kind, noun: targetNouns[kind] })
  if (issue) throw new PublicActionError(issue, { code: 'validation' })
}

/** An account that acts now. An API token acts for an administrator without being one at the keyboard. */
type ActingAccount = WorkflowAccount & { tokenId?: string; scopes?: readonly ApiTokenScope[] }

/**
 * What the token adds to the account's own limits; true without one. An older token lacks the scope for virtual
 * machines, however much else it may do: a person has to make a new one. No token reaches containers.
 */
export const tokenMayUseKind = ({ tokenId, scopes }: ActingAccount, kind: WorkflowTargetKind) =>
  tokenId === undefined ||
  kind === 'device' ||
  (kind === 'virtual-machine' && !!scopes?.includes('virtual-machines:use'))

/**
 * Checks the account itself, and the token it acts with, for a kind of machine. It comes before any step is looked at:
 * a workflow without commands needs it too.
 */
export const assertMayUseKind = (account: ActingAccount, kind: WorkflowTargetKind) => {
  if (kind === 'virtual-machine' && !tokenMayUseKind(account, kind)) {
    throw new PublicActionError('This token needs the scope virtual-machines:use.', { code: 'forbidden', status: 403 })
  }
  if (!administratorOnlyTargets.includes(kind)) return
  if (!mayUseTargetKind(account, kind)) {
    throw new PublicActionError('Only administrators can use workflows for Docker containers.', {
      code: 'forbidden',
      status: 403
    })
  }
  if (!tokenMayUseKind(account, kind)) {
    throw new PublicActionError('The API cannot change or run workflows for Docker containers.', {
      code: 'forbidden',
      status: 403
    })
  }
}

/** The kind of a machine. A connected device is a device that offers less. */
export const kindOf = (on: WorkflowTargetOffer): WorkflowTargetKind => (on === 'external-device' ? 'device' : on)

/** Whether the account may use what the command needs there. False when the machine lacks it. */
export const mayRunOn = (account: WorkflowAccount, on: WorkflowTargetOffer, { needs }: Pick<CommandNeeds, 'needs'>) =>
  mayUseTargetKind(account, kindOf(on)) &&
  offersAll(on, needs) &&
  permissionsFor(on, needs).every(permission => hasPermission(account.permissions, permission)) &&
  (!needs.includes('exec') || hasDockerTerminalPrivilege(account, dockerOpenTerminal))

/** Whether the account may use a command that belongs to no workflow yet: on at least one kind that can run it. */
export const mayRunOnSomeKind = (account: WorkflowAccount, command: Pick<CommandNeeds, 'needs'>) =>
  workflowTargetKinds.some(kind => mayRunOn(account, kind, command))

/** Refuses a command that the machine lacks, or that the account may not use there. */
export const assertMayRunOn = (account: WorkflowAccount, on: WorkflowTargetOffer, command: CommandNeeds) => {
  if (mayRunOn(account, on, command)) return
  if (on === 'external-device') {
    throw new PublicActionError(`Command "${command.uses}" is unavailable for this external device or account.`, {
      code: 'forbidden',
      status: 403
    })
  }
  if (!offersAll(on, command.needs)) {
    throw new PublicActionError(`Command "${command.uses}" cannot run on ${targetNouns[on]}.`, { code: 'validation' })
  }
  throw new PublicActionError(`You do not have permission to run "${command.uses}" on ${targetNouns[on]}.`, {
    code: 'forbidden',
    status: 403
  })
}
