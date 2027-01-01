import { isDefaultAiCapability, isSelectableAiCapability } from '@rebroid/core/automation/ai-run'
import { stepUsesAi, visitAutomationSteps, type AutomationDefinition } from '@rebroid/core/automation/definition'
import { notYetRunnable } from '@rebroid/core/automation/not-yet-runnable'
import {
  externalDefinitionIssue,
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
import { assertAssistantStep, assertAssistantTarget, assistantMayUseStep } from './assistant-rules'
import { orchestratorAutomationsClient } from './client'
import { assertShellRules } from './shell-rules'
import {
  assertMayRunOn,
  assertMayUseKind,
  assertWorkflowType,
  kindOf,
  mayRunOn,
  mayRunOnSomeKind,
  missingPermissions,
  StepPermissionError,
  targetKindOf
} from './target-permissions'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type { RefusedStep } from '@/shared/model/workflows/refused-step'

type CurrentAutomationUser = Pick<
  Awaited<ReturnType<typeof getCurrentUserContext>>,
  'permissions' | 'isPlatformAdmin' | 'tokenId' | 'scopes'
>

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

const canUseAutomationCommand = (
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

const unsupportedCommandError = (uses: string) =>
  new PublicActionError(`Unsupported automation command "${uses}".`, { code: 'validation' })

const defaultAiCapabilitiesFor = (commands: readonly AutomationCommand[]) =>
  commands.filter(command => isDefaultAiCapability(command.uses)).map(command => command.uses)

/** Checks everything that a command asks of the account on a machine: what it uses there, and what it needs anywhere. */
const assertCommand = (user: CurrentAutomationUser, on: WorkflowTargetOffer, command: AutomationCommand) => {
  const { uses, requiredPermissions, administratorOnly } = command
  assertMayRunOn(user, on, command)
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

/**
 * Checks every step of a workflow on the type of machine it declares. `target` is what it is about to run on, which
 * has to be of that type; without one the workflow is only being saved.
 */
export const assertDefinitionPermissions = async (
  user: CurrentAutomationUser,
  definition: AutomationDefinition,
  target?: WorkflowTargetOffer
) => {
  const notBuilt = notYetRunnable(definition)
  if (notBuilt) throw new PublicActionError(notBuilt, { code: 'validation' })
  if (target) {
    assertMayUseKind(user, kindOf(target))
    assertWorkflowType(definition, kindOf(target))
  }
  const on = target ?? targetKindOf(definition)
  assertMayUseKind(user, kindOf(on))
  assertAssistantTarget(user.scopes, on)
  if (on === 'external-device') assertAutomationPermission(user, 'devices:use-external')
  const commands = await orchestratorAutomationsClient.listCommands()
  const commandByUses = new Map(commands.map(command => [command.uses, command]))
  if (on === 'external-device') {
    // Only a managed device has Android's system, so a command that is not in the list counts as unsupported.
    const issue = externalDefinitionIssue(definition, uses => commandByUses.get(uses)?.needs ?? ['android-system'])
    if (issue) throw new PublicActionError(issue, { code: 'validation' })
  }
  let defaultAiCapabilities: string[] | undefined
  const assertCommandPermissions = (uses: string) => {
    const command = commandByUses.get(uses)
    if (!command) throw unsupportedCommandError(uses)
    assertCommand(user, on, command)
  }
  visitAutomationSteps(definition.spec.steps, step => {
    if (!('uses' in step)) return
    assertCommandPermissions(step.uses)
    assertAssistantStep(user.scopes, step, on)
    assertShellRules(user.scopes, step)
    // A command's own permissions do not tell that one of its steps names an AI model.
    if (stepUsesAi(step) && !hasPermission(user.permissions, 'automations:run-ai'))
      throw new StepPermissionError({ uses: step.uses, permission: 'automations:run-ai' }, on)
    if (step.uses === 'ai.run') {
      if (step.with.rawShellPolicy === 'allowlisted') assertRawShellPermission(user, commands)
      const { capabilities } = step.with
      if (capabilities === undefined) {
        defaultAiCapabilities ??= defaultAiCapabilitiesFor(
          commands.filter(
            command =>
              canUseAutomationCommand(user, command) &&
              mayRunOn(user, on, command) &&
              assistantMayUseStep(user.scopes, command.uses, on)
          )
        )
        return
      }
      if (!Array.isArray(capabilities) || !capabilities.every(uses => typeof uses === 'string')) {
        throw new PublicActionError('AI capabilities must be a list of command names.', { code: 'validation' })
      }
      for (const capability of capabilities) {
        const uses = capability.trim()
        if (!isSelectableAiCapability(uses)) {
          throw new PublicActionError(`Command "${uses}" is unavailable to the device agent.`, { code: 'validation' })
        }
        assertCommandPermissions(uses)
        assertAssistantStep(user.scopes, { uses, with: {} }, on)
      }
    }
  })
  return defaultAiCapabilities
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

export const validatePermittedWorkflowYaml = async (user: CurrentAutomationUser, yaml: string) => {
  const validation = await orchestratorAutomationsClient.validateYaml(yaml)
  if (validation.definition) await assertDefinitionPermissions(user, validation.definition)
  return validation
}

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
