import { isDefaultAiCapability, isSelectableAiCapability } from '@rebroid/core/automation/ai-run'
import { stepUsesAi, visitAutomationSteps, type AutomationDefinition } from '@rebroid/core/automation/definition'
import {
  externalDefinitionIssue,
  type WorkflowTargetKind,
  type WorkflowTargetOffer
} from '@rebroid/core/automation/target-capabilities'
import { recordAuditEvent } from '@/server/audit/events'
import { assertPermission } from '@/server/auth/permission-errors'
import { PublicActionError } from '@/server/errors/public-action-error'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { isAndroidWorkflow } from '@/shared/model/workflows/workflow-machine'
import { canTargetExternalDevice } from '@/shared/permissions/external-devices'
import { allPermissionIds, hasPermission, type PermissionId } from '@/shared/permissions/permissions'
import { targetPermissions } from '@/shared/permissions/workflows'
import { requireOwnedRuntimeContext, ownedRuntimeControlMessage } from '../applications/actions/common/action-helpers'
import { externalDeviceClient } from '../external-devices/client'
import { requireFeature } from '../features'
import { isFeatureOffError, OrchestratorRequestError } from '../request'
import { orchestratorAutomationsClient } from './client'
import { assertShellRules } from './shell-rules'
import {
  assertMayRunOn,
  assertMayUseKind,
  assertWorkflowType,
  kindOf,
  mayRunOn,
  mayRunOnSomeKind,
  targetKindOf
} from './target-permissions'
import type { AutomationCommand, RunAutomationInput } from '@/shared/contracts/automation'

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

/** Checks that the account may use connected devices, and this command on them. */
export const assertExternalCommandPermission = async (user: CurrentAutomationUser, uses: string) => {
  assertAutomationPermission(user, 'devices:use-external')
  const command = (await orchestratorAutomationsClient.listCommands()).find(item => item.uses === uses)
  if (!command) throw unsupportedCommandError(uses)
  assertMayRunOn(user, 'external-device', command)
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
  if (target) {
    assertMayUseKind(user, kindOf(target))
    assertWorkflowType(definition, kindOf(target))
  }
  const on = target ?? targetKindOf(definition)
  assertMayUseKind(user, kindOf(on))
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
    assertMayRunOn(user, on, command)
    for (const permission of command.requiredPermissions) {
      if (!commandPermissionIsKnown(permission)) {
        throw new PublicActionError(`Automation command "${uses}" requires an unknown permission.`, {
          code: 'forbidden'
        })
      }
      assertAutomationPermission(user, permission)
    }
    if (command.administratorOnly && !user.isPlatformAdmin) throw administratorOnlyError()
  }
  visitAutomationSteps(definition.spec.steps, step => {
    if (!('uses' in step)) return
    assertCommandPermissions(step.uses)
    assertShellRules(user.scopes, step)
    // A command's own permissions do not tell that one of its steps names an AI model.
    if (stepUsesAi(step)) assertAutomationPermission(user, 'automations:run-ai')
    if (step.uses === 'ai.run') {
      if (step.with.rawShellPolicy === 'allowlisted') assertRawShellPermission(user, commands)
      const { capabilities } = step.with
      if (capabilities === undefined) {
        defaultAiCapabilities ??= defaultAiCapabilitiesFor(
          commands.filter(command => canUseAutomationCommand(user, command) && mayRunOn(user, on, command))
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
      }
    }
  })
  return defaultAiCapabilities
}

export const listPermittedAutomationCommands = async (user: CurrentAutomationUser) => {
  const commands = await orchestratorAutomationsClient.listCommands()
  return commands.filter(command => canUseAutomationCommand(user, command))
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

export const assertTargetApplication = async (targetDeviceId: string) => {
  if (!targetDeviceId) throw new PublicActionError('Choose a target device.', { code: 'validation', status: 400 })
  try {
    await requireOwnedRuntimeContext(targetDeviceId, ownedRuntimeControlMessage)
  } catch (error) {
    if (!(error instanceof OrchestratorRequestError) || error.status !== 404) throw error
    const user = await getCurrentUserContext()
    assertAutomationPermission(user, 'devices:use-external')
    const device = await externalDeviceClient.get(targetDeviceId, {
      userId: user.ownerUserId,
      administrator: user.isPlatformAdmin
    })
    if (!canTargetExternalDevice(user, device)) {
      throw new PublicActionError('Target device was not found.', { code: 'not_found', status: 404 })
    }
    return device
  }
}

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

/** The device was removed, its feature is off, or the account may no longer use it. */
const isLostTarget = (error: unknown) =>
  isFeatureOffError(error) ||
  ((error instanceof OrchestratorRequestError || error instanceof PublicActionError) &&
    (error.status === 403 || error.status === 404))

export const requireRunnableWorkflow = async (
  user: CurrentAutomationUser & { ownerUserId: string },
  automationId: string,
  target: Pick<RunAutomationInput, 'targetDeviceId' | 'startPolicy' | 'attachmentId'> & ProfileChoice,
  options?: {
    manualRun?: true
    unattended?: true
    definition?: AutomationDefinition
    /** A schedule that already has this workflow and this device, also one that can no longer run. */
    stored?: boolean
  }
) => {
  if (options?.manualRun && target.startPolicy === 'start-if-needed') {
    assertAutomationPermission(user, 'applications:start')
  }
  assertRunProfilePermission(user, target)
  const external = await assertTargetApplication(target.targetDeviceId).catch((error: unknown) => {
    if (options?.stored && isLostTarget(error)) return undefined
    throw error
  })
  // An API run may omit the attachment when the owner lets workflows connect the device.
  const connectsForRun = options?.unattended && external?.unattendedConnect && target.attachmentId === undefined
  if (options?.manualRun && !connectsForRun) assertCurrentExternalAttachment(external, target.attachmentId)
  if (external && (target.startPolicy === 'start-if-needed' || target.profileMode || target.profileName)) {
    throw new PublicActionError('External devices use their verified connection without startup or profiles.', {
      code: 'validation'
    })
  }
  const workflow = await orchestratorAutomationsClient.get(user.ownerUserId, automationId)
  // A schedule cannot run once its workflow is for another type, but it can still be renamed or turned off.
  if (options?.stored && !isAndroidWorkflow(workflow)) return workflow
  // A draft run checks the steps it will actually run.
  await assertDefinitionPermissions(
    user,
    options?.definition ?? workflow.definition,
    external ? 'external-device' : 'device'
  )
  return workflow
}

export const assertCurrentExternalAttachment = (
  external: Awaited<ReturnType<typeof assertTargetApplication>>,
  attachmentId?: string
) => {
  if (
    external
      ? !attachmentId || external.connection.state !== 'ready' || attachmentId !== external.connection.attachmentId
      : attachmentId !== undefined
  ) {
    throw new PublicActionError('The verified attachment changed. Open the device viewer again.', {
      code: 'conflict',
      status: 409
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
