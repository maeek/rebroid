import {
  machineTypeIssue,
  machineTypePurpose,
  machineTypeTargets,
  targetNouns
} from '@rebroid/core/automation/machine-types'
import { stepRefusalFailure, type StepRefusal } from '@rebroid/core/automation/run-failures'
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
import { allPermissionIds, hasPermission } from '@/shared/permissions/permissions'
import { mayUseTargetKind, type WorkflowAccount } from '@/shared/permissions/workflows'
import { assertAssistantTarget, assistantMayUseTarget, isAssistant, type AssistantSubject } from './assistant-rules'
import type { ApiTokenScope } from '@/shared/contracts/api-token'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type { AutomationDefinition } from '@rebroid/core/automation/definition'

type CommandNeeds = Pick<AutomationCommand, 'uses' | 'needs'>

/** The kind of target a workflow runs on. Null for one that runs without a machine. */
export const targetKindOf = (definition: AutomationDefinition): WorkflowTargetKind | null => {
  const type = machineTypeOf(definition)
  return type && machineTypeTargets[type]
}

/** Refuses a workflow that is for another type of machine, or that runs without one. */
export const assertWorkflowType = (definition: AutomationDefinition, kind: WorkflowTargetKind | null) => {
  const type = machineTypeOf(definition)
  if (kind === null) {
    if (type === null) return
    throw new PublicActionError(`${machineTypePurpose(type)}, so choose one.`, { code: 'validation' })
  }
  const issue = machineTypeIssue(type, kind)
  if (issue) throw new PublicActionError(issue, { code: 'validation' })
}

/** An account that acts now. An API token acts for an administrator without being one at the keyboard. */
type ActingAccount = WorkflowAccount & AssistantSubject & { tokenId?: string; scopes?: readonly ApiTokenScope[] }

/** The scope that a token needs for workflows on a kind of machine. */
export const kindScopes = {
  'virtual-machine': 'virtual-machines:use',
  'container-workspace': 'container-workspaces:use',
  container: 'containers:use'
} as const satisfies Partial<Record<WorkflowTargetKind, ApiTokenScope>>

const scopeOf = (kind: WorkflowTargetKind): ApiTokenScope | undefined =>
  kind in kindScopes ? kindScopes[kind as keyof typeof kindScopes] : undefined

/**
 * What the token adds to the account's own limits; true without one. An older token lacks the scope for a kind of
 * machine that came later, however much else it may do: a person has to make a new one. A token reaches the
 * containers of Docker that Rebroid did not create only while an administrator allows it, in the rules for assistants
 * or in those for other tokens, and an assistant only while its owner does.
 */
export const tokenMayUseKind = (account: ActingAccount, kind: WorkflowTargetKind) => {
  const { tokenId, scopes } = account
  if (tokenId === undefined || kind === 'device') return true
  const scope = scopeOf(kind)
  if (scope === undefined || !scopes?.includes(scope)) return false
  if (kind !== 'container') return true
  return isAssistant(account) ? assistantMayUseTarget(account, kind) : readAccessRules().dockerContainers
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
  if (kind === 'container') assertAssistantTarget(account, kind)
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

/** What the account lacks for a command that works there: for what it uses of the machine, and for the command itself. */
export const missingPermissions = (
  account: WorkflowAccount,
  on: WorkflowTargetOffer,
  { needs, requiredPermissions }: Pick<AutomationCommand, 'needs' | 'requiredPermissions'>
) =>
  allPermissionIds.filter(
    permission =>
      (permissionsFor(on, needs).includes(permission) || requiredPermissions.includes(permission)) &&
      !hasPermission(account.permissions, permission)
  )

/** Whether the account may use a command that belongs to no workflow yet: on at least one kind that can run it. */
export const mayRunOnSomeKind = (account: WorkflowAccount, command: Pick<CommandNeeds, 'needs'>) =>
  workflowTargetKinds.some(kind => mayRunOn(account, kind, command))

/** An account may not use a step for want of a permission. A run, a schedule and the console name both. */
export class StepPermissionError extends PublicActionError {
  constructor(
    readonly refusal: StepRefusal,
    /** Null for a step that runs on no machine. */
    on: WorkflowTargetOffer | null
  ) {
    super(
      `You do not have permission to run "${refusal.uses}"${on ? ` on ${targetNouns[kindOf(on)]}` : ''}: ${refusal.permission} is missing.`,
      {
        code: 'forbidden',
        status: 403,
        messageKey: 'sharedUi.runFailure.reason',
        messageValues: stepRefusalFailure(refusal)
      }
    )
    this.name = 'StepPermissionError'
  }
}

/** Refuses a command that the machine lacks, or that the account may not use there. */
export const assertMayRunOn = (account: WorkflowAccount, on: WorkflowTargetOffer, command: CommandNeeds) => {
  if (mayRunOn(account, on, command)) return
  const missing = permissionsFor(on, command.needs).find(permission => !hasPermission(account.permissions, permission))
  if (missing && offersAll(on, command.needs))
    throw new StepPermissionError({ uses: command.uses, permission: missing }, on)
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
