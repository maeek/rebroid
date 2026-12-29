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
import { readAccessRules } from '@/server/persistence/access-rules-repository'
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
  'container-workspace': 'a container workspace',
  container: 'a Docker container'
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

/** The scope that a token needs for workflows on a kind of machine. */
const kindScopes = {
  'virtual-machine': 'virtual-machines:use',
  'container-workspace': 'container-workspaces:use',
  container: 'containers:use'
} as const satisfies Partial<Record<WorkflowTargetKind, ApiTokenScope>>

const scopeOf = (kind: WorkflowTargetKind): ApiTokenScope | undefined =>
  kind in kindScopes ? kindScopes[kind as keyof typeof kindScopes] : undefined

/**
 * What the token adds to the account's own limits; true without one. An older token lacks the scope for a kind of
 * machine that came later, however much else it may do: a person has to make a new one. A token reaches the
 * containers of Docker that Rebroid did not create only while an administrator allows it.
 */
export const tokenMayUseKind = ({ tokenId, scopes }: ActingAccount, kind: WorkflowTargetKind) => {
  if (tokenId === undefined || kind === 'device') return true
  const scope = scopeOf(kind)
  if (scope === undefined || !scopes?.includes(scope)) return false
  return kind !== 'container' || readAccessRules().dockerContainers
}

/**
 * Checks the account itself, and the token it acts with, for a kind of machine. It comes before any step is looked at:
 * a workflow without commands needs it too.
 */
export const assertMayUseKind = (account: ActingAccount, kind: WorkflowTargetKind) => {
  const scope = scopeOf(kind)
  if (scope && account.tokenId !== undefined && !account.scopes?.includes(scope)) {
    throw new PublicActionError(`This token needs the scope ${scope}.`, { code: 'forbidden', status: 403 })
  }
  if (!administratorOnlyTargets.includes(kind)) return
  if (!mayUseTargetKind(account, kind)) {
    throw new PublicActionError('Only administrators can use workflows for Docker containers.', {
      code: 'forbidden',
      status: 403
    })
  }
  if (!tokenMayUseKind(account, kind)) {
    throw new PublicActionError('The administrator does not let API tokens use Docker containers.', {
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
