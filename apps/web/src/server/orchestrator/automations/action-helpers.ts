import { isDefaultAiCapability } from '@rebroid/core/automation/ai-run'
import {
  offersAll,
  workflowTargetKinds,
  type WorkflowTargetKind,
  type WorkflowTargetOffer
} from '@rebroid/core/automation/target-capabilities'
import { recordAuditEvent } from '@/server/audit/events'
import { assertPermission } from '@/server/auth/permission-errors'
import { PublicActionError } from '@/server/errors/public-action-error'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { allPermissionIds, hasPermission, type PermissionId } from '@/shared/permissions/permissions'
import { mayUseTargetKind, targetPermissions } from '@/shared/permissions/workflows'
import { requireFeature } from '../features'
import { orchestratorAutomationsClient } from './client'
import {
  assertMayRunOn,
  mayRunOn,
  mayRunOnSomeKind,
  missingPermissions,
  StepPermissionError
} from './target-permissions'
import type { OperationActor } from '@/server/auth/operation-actor'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type { RefusedStep } from '@/shared/model/workflows/refused-step'

export type CurrentAutomationUser = Pick<
  Awaited<ReturnType<typeof getCurrentUserContext>>,
  'ownerUserId' | 'permissions' | 'isPlatformAdmin' | 'tokenId' | 'scopes'
> &
  Pick<OperationActor, 'assistant' | 'workflow'>

export const assertAutomationPermission = (user: CurrentAutomationUser, permission: PermissionId) =>
  assertPermission(user.permissions, permission, 'You do not have permission to use automations.')

/** Checks that the account may see the kind of machine a workflow is to run on. */
export const assertMayViewTarget = (user: CurrentAutomationUser, kind: WorkflowTargetKind) => {
  for (const permission of targetPermissions[kind]) assertAutomationPermission(user, permission)
}

export const requireAutomationUser = async (permission: PermissionId, response?: 'api') => {
  const user = await getCurrentUserContext(response)
  assertAutomationPermission(user, permission)
  return user
}

/** The workflows feature must be on, then the account must manage automations. */
export const requireWorkflowManager = async (response?: 'api') => {
  await requireFeature('feature.workflows', response)
  return requireAutomationUser('automations:manage', response)
}

const commandPermissionIsKnown = (permission: string): permission is PermissionId =>
  allPermissionIds.some(candidate => candidate === permission)

export const canUseAutomationCommand = (
  user: CurrentAutomationUser,
  command: Pick<AutomationCommand, 'requiredPermissions' | 'administratorOnly' | 'needs'>
) =>
  mayRunOnSomeKind(user, command) &&
  (!command.administratorOnly || user.isPlatformAdmin) &&
  command.requiredPermissions.every(
    permission => commandPermissionIsKnown(permission) && hasPermission(user.permissions, permission)
  )

const administratorOnlyError = () =>
  new PublicActionError('Android shell access is limited to administrators while devices can reach the host.', {
    code: 'forbidden',
    status: 403
  })

// The orchestrator marks commands that reach root in a privileged device. Raw AI shell uses the same permission.
export const assertRawShellPermission = (user: CurrentAutomationUser, commands: readonly AutomationCommand[]) => {
  assertAutomationPermission(user, 'automations:run-adb-shell')
  const administratorOnly = commands.some(
    command => command.administratorOnly && command.requiredPermissions.includes('automations:run-adb-shell')
  )
  if (administratorOnly && !user.isPlatformAdmin) throw administratorOnlyError()
}

export const unsupportedCommandError = (uses: string) =>
  new PublicActionError(`Unsupported automation command "${uses}".`, { code: 'validation' })

export const defaultAiCapabilitiesFor = (commands: readonly AutomationCommand[]) =>
  commands.filter(command => isDefaultAiCapability(command.uses)).map(command => command.uses)

/**
 * Checks everything that a command asks of the account: what it uses of the machine, and what it needs anywhere.
 * Without a machine only the commands work that use none.
 */
export const assertCommand = (
  user: CurrentAutomationUser,
  on: WorkflowTargetOffer | null,
  command: AutomationCommand
) => {
  const { uses, needs, requiredPermissions, administratorOnly } = command
  if (on) assertMayRunOn(user, on, command)
  else if (needs.length > 0)
    throw new PublicActionError(`Command "${uses}" needs a machine, and this workflow runs without one.`, {
      code: 'validation'
    })
  for (const permission of requiredPermissions) {
    if (!commandPermissionIsKnown(permission)) {
      throw new PublicActionError(`Automation command "${uses}" requires an unknown permission.`, { code: 'forbidden' })
    }
    if (!hasPermission(user.permissions, permission)) throw new StepPermissionError({ uses, permission }, on)
  }
  if (administratorOnly && !user.isPlatformAdmin) throw administratorOnlyError()
}

/** Checks one command on a device, and that the account may use connected devices when it is one. */
export const assertDeviceCommand = async (
  user: CurrentAutomationUser,
  on: 'device' | 'external-device',
  uses: string
) => {
  if (on === 'external-device') assertAutomationPermission(user, 'devices:use-external')
  const command = (await orchestratorAutomationsClient.listCommands()).find(item => item.uses === uses)
  if (!command) throw unsupportedCommandError(uses)
  assertCommand(user, on, command)
}

export const listPermittedAutomationCommands = async (user: CurrentAutomationUser) => {
  const commands = await orchestratorAutomationsClient.listCommands()
  return commands.filter(command => canUseAutomationCommand(user, command))
}

/** What the workflow editor offers, and the steps it can only name because the account lacks a permission for them. */
export const listEditorSteps = async (user: CurrentAutomationUser) => {
  const all = await orchestratorAutomationsClient.listCommands()
  const refused: RefusedStep[] = workflowTargetKinds
    .filter(kind => mayUseTargetKind(user, kind))
    .flatMap(kind =>
      all
        .filter(({ needs }) => offersAll(kind, needs))
        .map(command => ({ uses: command.uses, kind, missing: missingPermissions(user, kind, command) }))
        .filter(({ missing }) => missing.length > 0)
    )
  return { commands: all.filter(command => canUseAutomationCommand(user, command)), refused }
}

/** The steps an account may try or draft with on a machine: what it may run there, without the device agent's step. */
export const listCommandsFor = async (user: CurrentAutomationUser, on: WorkflowTargetOffer) =>
  (await listPermittedAutomationCommands(user)).filter(
    command => command.uses !== 'ai.run' && mayRunOn(user, on, command)
  )

/** What the AI agent may use on a device of the account when nothing else is named. */
export const listPermittedDefaultAiCapabilities = async (
  user: CurrentAutomationUser,
  on: 'device' | 'external-device'
) =>
  defaultAiCapabilitiesFor((await listPermittedAutomationCommands(user)).filter(command => mayRunOn(user, on, command)))

/** The profile that a request, or a stored schedule, picks for its device. */
export interface ProfileChoice {
  profileMode?: string | null
  profileName?: string | null
}

export const assertRunProfilePermission = (user: CurrentAutomationUser, input: ProfileChoice) => {
  if (
    (input.profileMode || input.profileName?.trim()) &&
    !hasPermission(user.permissions, 'applications:switch-profile')
  ) {
    throw new PublicActionError('You do not have permission to switch application profiles.', {
      code: 'forbidden',
      status: 403
    })
  }
}

export const recordAutomationAudit = (
  actorUserId: string,
  action: string,
  resourceId: string,
  resourceLabel: string,
  details?: Record<string, unknown>
) => {
  recordAuditEvent({
    actorUserId,
    actorLabel: actorUserId,
    category: 'application',
    action,
    resourceType: 'automation',
    resourceId,
    resourceLabel,
    details
  })
}
