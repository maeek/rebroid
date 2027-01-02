import 'server-only'
import { userService } from '@/server/auth/user'
import { PublicActionError } from '@/server/errors/public-action-error'
import { orchestratorAppCatalogClient } from '@/server/orchestrator/applications/catalog-client'
import { enforceRuntimeQuotas } from '@/server/orchestrator/applications/resource-quota'
import {
  assertAutomationPermission,
  assertDeviceCommand,
  assertRunProfilePermission
} from '@/server/orchestrator/automations/action-helpers'
import { assertAssistantMay } from '@/server/orchestrator/automations/assistant-rules'
import { assertDefinitionPermissions } from '@/server/orchestrator/automations/definition-permissions'
import { externalDeviceClient } from '@/server/orchestrator/external-devices/client'
import { hasPermission } from '@/shared/permissions/permissions'
import type { ApiTokenScope } from '@/shared/contracts/api-token'
import type { AssistantMark } from '@rebroid/core/access/assistant-mark'
import type { AutomationDefinition } from '@rebroid/core/automation/definition'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'

interface ExecutionGrant {
  maxOpenApps: number | null
  maxSessionSeconds?: number | null
  canUseInternet: boolean
  defaultAiCapabilities?: string[]
  /** For a start: the groups of the account, which decide its templates and the agents it may use. */
  groupIds?: readonly string[]
}

/** The steps that manage something are checked when each of them runs, in the request that has web do it. */
const atRun = ({ webhook }: { webhook?: boolean }) => ({
  withoutManagement: true as const,
  ...(webhook && { trigger: 'webhook' as const })
})

export const authorizeAutomationExecution = async (input: {
  ownerUserId: string
  definition: AutomationDefinition
  /** A device. Another machine comes in `target` instead, and a run without a machine has neither. */
  targetDeviceId?: string
  target?: Exclude<WorkflowTargetRef, { kind: 'device' }>
  attachmentId?: string
  command?: string
  profileMode?: string | null
  profileName?: string | null
  webhook?: boolean
  /** The API token that asked for the run, which adds limits of its own. */
  token?: { tokenId: string; scopes: readonly ApiTokenScope[] }
  /** The AI assistants that wrote the workflow, or what starts it: the run keeps to what each of them can do now. */
  assistant?: AssistantMark
  operation: 'attach' | 'start' | 'connect'
}): Promise<ExecutionGrant> => {
  const account = await userService.getUserById(input.ownerUserId)
  if (!account || account.disabled || account.passwordChangeRequired) {
    throw new PublicActionError('Account is not authorized.', { code: 'forbidden', status: 403 })
  }
  const user = {
    ownerUserId: account.id,
    groupIds: account.groupIds,
    isPlatformAdmin: account.isPlatformAdmin,
    permissions: account.effectivePermissions,
    quotas: account.effectiveQuotas,
    ...input.token,
    ...(input.assistant && { assistant: input.assistant })
  }
  if (input.webhook) assertAutomationPermission(user, 'automations:manage')
  assertAutomationPermission(user, 'automations:run')
  if (input.target?.kind === 'container') return authorizeOnContainer(input, user)
  if (input.target?.kind === 'container-workspace') return authorizeOnContainerWorkspace(input, user)
  if (input.target) return authorizeOnVirtualMachine(input, user)
  const { targetDeviceId } = input
  if (targetDeviceId === undefined) return authorizeWithoutMachine(input, user)
  const external = input.attachmentId !== undefined || input.operation === 'connect'
  const defaultAiCapabilities = await assertDefinitionPermissions(
    user,
    input.definition,
    external ? 'external-device' : 'device',
    atRun(input)
  )
  // The definition alone does not tell that the agent lost one of the tools it was given when the run started.
  if (input.command && input.operation !== 'connect')
    await assertDeviceCommand(user, external ? 'external-device' : 'device', input.command)
  if (input.attachmentId) {
    if (input.operation !== 'attach' || input.profileMode || input.profileName) {
      throw new PublicActionError('Verified external devices support attachment only.', {
        code: 'forbidden',
        status: 403
      })
    }
    await externalDeviceClient.attachment(targetDeviceId, input.attachmentId, {
      userId: account.id,
      administrator: account.isPlatformAdmin
    })
    return { maxOpenApps: user.quotas.maxOpenApps, canUseInternet: false, defaultAiCapabilities }
  }
  if (input.operation === 'connect') {
    assertAssistantMay(user, 'phones.connect')
    return authorizeUnattendedConnect({ ...input, targetDeviceId }, user, defaultAiCapabilities)
  }
  assertRunProfilePermission(user, input)
  const app = await orchestratorAppCatalogClient.getApplication(targetDeviceId)
  if (app.ownerUserId !== account.id)
    throw new PublicActionError('Application not found.', { code: 'not_found', status: 404 })
  if (input.operation === 'start') {
    assertAutomationPermission(user, 'applications:start')
    assertAssistantMay(user, 'android.power')
    await enforceRuntimeQuotas(app.runtime, user.quotas)
  }
  return {
    maxOpenApps: user.quotas.maxOpenApps,
    canUseInternet: hasPermission(user.permissions, 'applications:use-internet'),
    ...(defaultAiCapabilities === undefined ? {} : { defaultAiCapabilities }),
    ...(input.operation === 'start' && { groupIds: user.groupIds })
  }
}

/**
 * A run without a machine. The steps that it has besides those that manage something wait, run other workflows or work
 * on machines that a block names, and the orchestrator asks again for each of those machines.
 */
const authorizeWithoutMachine = async (
  input: Parameters<typeof authorizeAutomationExecution>[0],
  user: Parameters<typeof assertDefinitionPermissions>[0] & { quotas: { maxOpenApps: number | null } }
) => {
  if (input.operation !== 'attach' || input.attachmentId || input.profileMode || input.profileName)
    throw new PublicActionError('Workflows without a machine take no attachment, startup or profile options.', {
      code: 'forbidden',
      status: 403
    })
  const defaultAiCapabilities = await assertDefinitionPermissions(user, input.definition, null, atRun(input))
  return { maxOpenApps: user.quotas.maxOpenApps, canUseInternet: false, defaultAiCapabilities }
}

/**
 * A run on a virtual machine. The orchestrator knows who owns the machine and checks that itself, before this and
 * again before each step, so only the account's permissions for the steps are checked here. A start asks for the
 * account's limit on its own.
 */
const authorizeOnVirtualMachine = async (
  input: Pick<
    Parameters<typeof authorizeAutomationExecution>[0],
    'definition' | 'operation' | 'attachmentId' | 'profileMode' | 'profileName' | 'webhook'
  >,
  user: Parameters<typeof assertDefinitionPermissions>[0] & { quotas: { maxOpenApps: number | null } }
) => {
  if (input.operation !== 'attach' || input.attachmentId || input.profileMode || input.profileName) {
    throw new PublicActionError('Virtual machines take no attachment, startup or profile options.', {
      code: 'forbidden',
      status: 403
    })
  }
  assertAutomationPermission(user, 'virtual-machines:view')
  const defaultAiCapabilities = await assertDefinitionPermissions(
    user,
    input.definition,
    'virtual-machine',
    atRun(input)
  )
  return { maxOpenApps: user.quotas.maxOpenApps, canUseInternet: false, defaultAiCapabilities }
}

/**
 * A run on a container workspace. As for a virtual machine, the orchestrator checks who owns it. A start obeys the
 * account's limit, and its groups as when a person starts it.
 */
const authorizeOnContainerWorkspace = async (
  input: Pick<
    Parameters<typeof authorizeAutomationExecution>[0],
    'definition' | 'operation' | 'attachmentId' | 'profileMode' | 'profileName' | 'webhook'
  >,
  user: Parameters<typeof assertDefinitionPermissions>[0] & {
    quotas: { maxOpenApps: number | null }
    groupIds: readonly string[]
  }
): Promise<ExecutionGrant> => {
  if (input.operation === 'connect' || input.attachmentId || input.profileMode || input.profileName) {
    throw new PublicActionError('Container workspaces take no attachment or profile options.', {
      code: 'forbidden',
      status: 403
    })
  }
  const starts = input.operation === 'start'
  assertAutomationPermission(user, 'container-workspaces:view')
  if (starts) assertAutomationPermission(user, 'container-workspaces:operate')
  const defaultAiCapabilities = await assertDefinitionPermissions(
    user,
    input.definition,
    'container-workspace',
    atRun(input)
  )
  return {
    maxOpenApps: user.quotas.maxOpenApps,
    canUseInternet: false,
    defaultAiCapabilities,
    ...(starts && { groupIds: user.groupIds })
  }
}

/**
 * A run on a container. Containers have no owner, so the account has to be an administrator, whatever the steps do.
 * The orchestrator checks the container itself.
 */
const authorizeOnContainer = async (
  input: Parameters<typeof authorizeAutomationExecution>[0],
  user: Parameters<typeof assertDefinitionPermissions>[0] & { quotas: { maxOpenApps: number | null } }
) => {
  if (input.operation !== 'attach' || input.attachmentId || input.profileMode || input.profileName || input.webhook) {
    throw new PublicActionError('Workflows for containers take no options, and no webhook starts them.', {
      code: 'forbidden',
      status: 403
    })
  }
  const defaultAiCapabilities = await assertDefinitionPermissions(user, input.definition, 'container', atRun(input))
  return { maxOpenApps: user.quotas.maxOpenApps, canUseInternet: false, defaultAiCapabilities }
}

/**
 * A workflow connects an offline remembered device only when its owner may enroll and use
 * external devices and has let workflows connect it. The owner's limits come back with it.
 */
const authorizeUnattendedConnect = async (
  input: { targetDeviceId: string; command?: string; profileMode?: string | null; profileName?: string | null },
  user: {
    ownerUserId: string
    permissions: Parameters<typeof hasPermission>[0]
    quotas: { maxOpenApps: number | null; maxSessionSeconds: number | null }
  },
  defaultAiCapabilities: string[] | undefined
) => {
  if (input.command || input.profileMode || input.profileName) {
    throw new PublicActionError('Workflow connections support no command or profile.', {
      code: 'forbidden',
      status: 403
    })
  }
  const canEnroll = hasPermission(user.permissions, 'devices:enroll-external')
  const canUse = hasPermission(user.permissions, 'devices:use-external')
  if (!canEnroll || !canUse) {
    throw new PublicActionError('You lack permission to connect external devices.', { code: 'forbidden', status: 403 })
  }
  const device = await externalDeviceClient.get(input.targetDeviceId, {
    userId: user.ownerUserId,
    administrator: false,
    canEnroll,
    canUse
  })
  if (device.ownerUserId !== user.ownerUserId || !device.unattendedConnect) {
    throw new PublicActionError('Workflows may not connect this device.', { code: 'forbidden', status: 403 })
  }
  return {
    maxOpenApps: user.quotas.maxOpenApps,
    maxSessionSeconds: user.quotas.maxSessionSeconds,
    canUseInternet: false,
    defaultAiCapabilities
  }
}
