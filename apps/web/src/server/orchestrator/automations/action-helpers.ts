import { isDefaultAiCapability, isSelectableAiCapability } from '@rebroid/core/automation/ai-run'
import { stepUsesAi, visitAutomationSteps, type AutomationDefinition } from '@rebroid/core/automation/definition'
import { externalAutomationCapability, externalDefinitionIssue } from '@rebroid/core/automation/device-capabilities'
import { machineTypeTargets } from '@rebroid/core/automation/machine-types'
import { recordAuditEvent } from '@/server/audit/events'
import { assertPermission } from '@/server/auth/permission-errors'
import { PublicActionError } from '@/server/errors/public-action-error'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { isAndroidWorkflow } from '@/shared/model/workflows/workflow-machine'
import { canTargetExternalDevice } from '@/shared/permissions/external-devices'
import { allPermissionIds, hasPermission, type PermissionId } from '@/shared/permissions/permissions'
import { requireOwnedRuntimeContext, ownedRuntimeControlMessage } from '../applications/actions/common/action-helpers'
import { externalDeviceClient } from '../external-devices/client'
import { requireFeature } from '../features'
import { isFeatureOffError, OrchestratorRequestError } from '../request'
import { orchestratorAutomationsClient } from './client'
import {
  assertMayRunOnKind,
  assertMayUseKind,
  assertWorkflowType,
  mayRunOnKind,
  mayRunOnSomeKind,
  runsOnKind,
  targetKindOf
} from './target-permissions'
import type { AutomationCommand, RunAutomationInput } from '@/shared/contracts/automation'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import type { WorkflowTargetKind } from '@rebroid/core/automation/target-capabilities'

type CurrentAutomationUser = Pick<
  Awaited<ReturnType<typeof getCurrentUserContext>>,
  'permissions' | 'isPlatformAdmin' | 'tokenId'
>

export const assertAutomationPermission = (user: CurrentAutomationUser, permission: PermissionId) =>
  assertPermission(user.permissions, permission, 'You do not have permission to use automations.')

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

const defaultAiCapabilitiesFor = (commands: readonly AutomationCommand[]) =>
  commands.filter(command => isDefaultAiCapability(command.uses)).map(command => command.uses)

const externalPermission = {
  screen: 'applications:capture-screenshot',
  input: 'applications:control-viewer',
  clipboard: 'applications:sync-clipboard'
} as const

const allowsExternalCommand = (user: CurrentAutomationUser, uses: string) => {
  const capability = externalAutomationCapability(uses)
  return (
    capability === 'neutral' ||
    (capability !== undefined && hasPermission(user.permissions, externalPermission[capability]))
  )
}

export const assertExternalCommandPermission = (user: CurrentAutomationUser, uses: string) => {
  assertAutomationPermission(user, 'devices:use-external')
  if (!allowsExternalCommand(user, uses)) {
    throw new PublicActionError(`Command "${uses}" is unavailable for this external device or account.`, {
      code: 'forbidden',
      status: 403
    })
  }
}

/**
 * Checks every step of a workflow on the type of machine it declares. `target` is what it is about to run on, which
 * has to be of that type; without one the workflow is only being saved.
 */
export const assertDefinitionPermissions = async (
  user: CurrentAutomationUser,
  definition: AutomationDefinition,
  target?: WorkflowTargetKind | 'external'
) => {
  const external = target === 'external'
  if (target) {
    const targetKind = external ? 'device' : target
    assertMayUseKind(user, targetKind)
    assertWorkflowType(definition, targetKind)
  }
  const kind = targetKindOf(definition)
  assertMayUseKind(user, kind)
  if (external) {
    assertAutomationPermission(user, 'devices:use-external')
    const issue = externalDefinitionIssue(definition)
    if (issue) throw new PublicActionError(issue, { code: 'validation' })
  }
  const commands = await orchestratorAutomationsClient.listCommands()
  const commandByUses = new Map(commands.map(command => [command.uses, command]))
  let defaultAiCapabilities: string[] | undefined
  const assertCommandPermissions = (uses: string) => {
    if (external) assertExternalCommandPermission(user, uses)
    const command = commandByUses.get(uses)
    if (!command) {
      throw new PublicActionError(`Unsupported automation command "${uses}".`, { code: 'validation' })
    }
    for (const permission of command.requiredPermissions) {
      if (!commandPermissionIsKnown(permission)) {
        throw new PublicActionError(`Automation command "${uses}" requires an unknown permission.`, {
          code: 'forbidden'
        })
      }
      assertAutomationPermission(user, permission)
    }
    assertMayRunOnKind(user, kind, command)
    if (command.administratorOnly && !user.isPlatformAdmin) throw administratorOnlyError()
  }
  visitAutomationSteps(definition.spec.steps, step => {
    if (!('uses' in step)) return
    assertCommandPermissions(step.uses)
    // A command's own permissions do not tell that one of its steps names an AI model.
    if (stepUsesAi(step)) assertAutomationPermission(user, 'automations:run-ai')
    if (step.uses === 'ai.run') {
      if (step.with.rawShellPolicy === 'allowlisted') assertRawShellPermission(user, commands)
      const { capabilities } = step.with
      if (capabilities === undefined) {
        defaultAiCapabilities ??= defaultAiCapabilitiesFor(
          commands.filter(
            command =>
              canUseAutomationCommand(user, command) && (!external || allowsExternalCommand(user, command.uses))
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
      }
    }
  })
  return defaultAiCapabilities
}

export const listPermittedAutomationCommands = async (user: CurrentAutomationUser) => {
  const commands = await orchestratorAutomationsClient.listCommands()
  return commands.filter(command => canUseAutomationCommand(user, command))
}

/** The steps an account may try on one device: what it may run there, without the device agent's AI step. */
export const listStepTrialCommands = async (user: CurrentAutomationUser, external: boolean) =>
  (await listPermittedAutomationCommands(user)).filter(
    command =>
      command.uses !== 'ai.run' &&
      runsOnKind('device', command) &&
      (!external || allowsExternalCommand(user, command.uses))
  )

export const validatePermittedWorkflowYaml = async (user: CurrentAutomationUser, yaml: string) => {
  const validation = await orchestratorAutomationsClient.validateYaml(yaml)
  if (validation.definition) await assertDefinitionPermissions(user, validation.definition)
  return validation
}

/** The steps AI may draft with: what the account may run on the type of machine the draft is for. */
export const listPermittedDraftCommands = async (
  user: CurrentAutomationUser,
  { machineType = 'android', external = false }: { machineType?: WorkflowMachineType; external?: boolean } = {}
) => {
  const kind = machineTypeTargets[machineType]
  return (await listPermittedAutomationCommands(user))
    .filter(
      command =>
        command.uses !== 'ai.run' &&
        kind !== null &&
        mayRunOnKind(user, kind, command) &&
        (!external || allowsExternalCommand(user, command.uses))
    )
    .map(command => command.uses)
}

export const listPermittedDefaultAiCapabilities = async (user: CurrentAutomationUser, external = false) =>
  defaultAiCapabilitiesFor(
    (await listPermittedAutomationCommands(user)).filter(
      command => !external || allowsExternalCommand(user, command.uses)
    )
  )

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

export const assertRunProfilePermission = (
  user: CurrentAutomationUser,
  input: Pick<RunAutomationInput, 'profileMode' | 'profileName'>
) => {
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
  target: RunAutomationInput,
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
  await assertDefinitionPermissions(user, options?.definition ?? workflow.definition, external ? 'external' : 'device')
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
