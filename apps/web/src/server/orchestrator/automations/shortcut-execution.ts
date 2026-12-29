import { machineKeyIssue, valueInputs } from '@rebroid/core/automation/workflow-inputs'
import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { externalDeviceViewerHref } from '@/shared/model/applications/external-device-links'
import { containerWorkspaceViewerHref } from '@/shared/model/machines/container-workspace'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { virtualMachineFullPageHref } from '@/shared/model/machines/virtual-machine-links'
import { missingShortcutInputs } from '@/shared/model/shortcut-inputs'
import { isDeviceShortcutTarget, shortcutTargetKind } from '@/shared/model/shortcut-target'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { containerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'
import { canTargetExternalDevice } from '@/shared/permissions/external-devices'
import { hasPermission } from '@/shared/permissions/permissions'
import { canOpenVmConsole } from '@/shared/permissions/vm-console'
import { orchestratorAppCatalogClient } from '../applications/catalog-client'
import { containerWorkspacesClient } from '../container-workspaces/client'
import { externalDeviceClient } from '../external-devices/client'
import { requireFeature } from '../features'
import { orchestratorPlatformClient } from '../platform/client'
import { orchestratorVirtualMachinesClient } from '../virtual-machines/client'
import {
  assertAutomationPermission,
  assertDefinitionPermissions,
  assertMayViewTarget,
  assertRunProfilePermission,
  recordAutomationAudit,
  type requireAutomationUser
} from './action-helpers'
import { orchestratorAutomationsClient } from './client'
import { containerRefusalError, pickedContainerError } from './schedule-target'
import { targetAuditDetails } from './target-audit'
import { assertMayUseKind } from './target-permissions'
import type { AutomationRun, RunAutomationInput, RunnableAutomationOption } from '@/shared/contracts/automation'
import type {
  ReviewedShortcutInputs,
  ShortcutRunResult,
  WorkflowShortcutInput
} from '@/shared/contracts/workflow-shortcut'

type ShortcutUser = Awaited<ReturnType<typeof requireAutomationUser>>
type Target = WorkflowShortcutInput['target']
type DeviceTarget = Extract<Target, { targetDeviceId: string }>
type HostedTarget = Exclude<Target, DeviceTarget>
type Invocation = NonNullable<RunAutomationInput['shortcutInvocation']>
const unavailableTarget = () =>
  new PublicActionError('This shortcut target is unavailable.', { code: 'not_found', status: 404 })

/** The virtual machine that a shortcut is saved for, which belongs to the account. */
async function ownVirtualMachineName(user: ShortcutUser, { hostId, uuid }: Extract<Target, { hostId: string }>) {
  await requireFeature('feature.virtual-machines', 'api')
  const { machines } = await orchestratorVirtualMachinesClient.listMachines({
    userId: user.ownerUserId,
    scope: 'owner'
  })
  const machine = machines.find(item => item.hostId === hostId && item.uuid === uuid)
  if (!machine) throw unavailableTarget()
  return virtualMachineName(machine)
}

/** The container workspace that a shortcut is saved for, which belongs to the account. */
async function ownContainerWorkspaceName(user: ShortcutUser, id: string) {
  await requireFeature('feature.container-workspaces', 'api')
  const { workspaces } = await containerWorkspacesClient.list({ userId: user.ownerUserId, scope: 'owner' })
  const workspace = workspaces.find(item => item.id === id)
  if (!workspace) throw unavailableTarget()
  return workspace.name
}

const hostedTargetName = (user: ShortcutUser, target: HostedTarget) => {
  if (target.kind === 'virtual-machine') return ownVirtualMachineName(user, target)
  return target.kind === 'container-workspace'
    ? ownContainerWorkspaceName(user, target.id)
    : workflowContainerName(target)
}

/** The container that a shortcut is saved for. It has to be the one that was picked. */
async function workflowContainerName({ name, id }: Extract<Target, { kind: 'container' }>) {
  await requireFeature('feature.docker', 'api')
  const containers = await orchestratorPlatformClient.listWorkflowContainers().catch((error: unknown) => {
    throw containerRefusalError(error)
  })
  const container = containers.find(item => item.name === name)
  if (!container) throw pickedContainerError('lost')
  if (id && container.id !== id) throw pickedContainerError('replaced')
  return name
}

/** A run looks nothing up: the orchestrator decides whether the machine is there for the account, as by hand. */
async function resolveHostedTarget(user: ShortcutUser, target: HostedTarget, forRun: boolean) {
  assertMayUseKind(user, target.kind)
  assertMayViewTarget(user, target.kind)
  const input = { target }
  if (forRun) return { targetName: '', input }
  return { targetName: await hostedTargetName(user, target), input }
}

async function resolveDevice(user: ShortcutUser, target: DeviceTarget, forRun: boolean) {
  const { targetDeviceId } = target
  if (target.kind === 'external') {
    assertAutomationPermission(user, 'devices:use-external')
    await requireFeature('feature.external-devices', 'api')
    const device = await externalDeviceClient.get(targetDeviceId, {
      userId: user.ownerUserId,
      administrator: user.isPlatformAdmin
    })
    if (!canTargetExternalDevice(user, device)) throw unavailableTarget()
    const attachmentId = device.connection.state === 'ready' ? device.connection.attachmentId : null
    if (forRun && !attachmentId) {
      throw new PublicActionError('Connect and verify this device before running its shortcut.', {
        code: 'conflict',
        fieldErrors: { attachmentId: ['A verified connection is required.'] },
        status: 409
      })
    }
    return { targetName: device.name, input: { targetDeviceId, ...(attachmentId && { attachmentId }) } }
  }
  if (target.startPolicy === 'start-if-needed') assertAutomationPermission(user, 'applications:start')
  const profile =
    target.profile.binding === 'pinned'
      ? { profileMode: target.profile.profileMode, profileName: target.profile.profileName }
      : { useCurrentProfile: true }
  if (target.profile.binding === 'pinned') assertRunProfilePermission(user, target.profile)
  const apps = await orchestratorAppCatalogClient.listApplicationSummaries(user.ownerUserId, {
    applicationIds: [targetDeviceId]
  })
  const app = apps.find(item => item.id === targetDeviceId && item.ownerUserId === user.ownerUserId)
  if (!app || app.currentStatus === 'removed' || app.currentStatus === 'removing') throw unavailableTarget()
  return { targetName: app.name, input: { targetDeviceId, startPolicy: target.startPolicy, ...profile } }
}

async function resolveShortcut(user: ShortcutUser, shortcut: WorkflowShortcutInput, forRun: boolean) {
  assertAutomationPermission(user, 'automations:run')
  // The workflow read checks the effective workflow feature and scopes the definition to its owner.
  const [workflow, target] = await Promise.all([
    orchestratorAutomationsClient.get(user.ownerUserId, shortcut.automationId),
    isDeviceShortcutTarget(shortcut.target)
      ? resolveDevice(user, shortcut.target, forRun)
      : resolveHostedTarget(user, shortcut.target, forRun)
  ])
  await assertDefinitionPermissions(
    user,
    workflow.definition,
    shortcut.target.kind === 'external' ? 'external-device' : shortcutTargetKind(shortcut.target)
  )
  return { workflow, ...target }
}

export async function validateShortcutExecution(user: ShortcutUser, shortcut: WorkflowShortcutInput) {
  if (shortcut.target.kind === 'container' && shortcut.presentation === 'open-viewer-on-success')
    throw new PublicActionError('A container has no viewer to open.', { code: 'validation', status: 400 })
  const { workflow, targetName } = await resolveShortcut(user, shortcut, false)
  const settings = shortcut.inputSettings
  if (settings) {
    if (settings.revision !== (workflow.inputRevision ?? 0))
      throw new PublicActionError('Workflow inputs changed. Reopen this shortcut and review the current fields.', {
        code: 'conflict',
        status: 409
      })
    const machineIssue = machineKeyIssue(workflow.definition.spec.inputs, settings.textValues)
    if (machineIssue) throw new PublicActionError(machineIssue, { code: 'validation' })
    const textKeys = new Set(
      valueInputs(workflow.definition.spec.inputs)
        .filter(input => input.type === 'text')
        .map(input => input.key)
    )
    if (Object.keys(settings.textValues).some(key => !textKeys.has(key))) {
      throw new PublicActionError('Only declared text inputs can be saved in a shortcut.', { code: 'validation' })
    }
  }
  return { targetName, workflowName: workflow.name }
}

/** What opens after a successful run: the screen of the machine, if it has one and the account may see it. */
function shortcutViewerHref(user: ShortcutUser, { presentation, target }: WorkflowShortcutInput, run: AutomationRun) {
  if (presentation !== 'open-viewer-on-success' || target.kind === 'container') return null
  if (target.kind === 'virtual-machine')
    return canOpenVmConsole(user.permissions) ? virtualMachineFullPageHref(target.hostId, target.uuid) : null
  if (target.kind === 'container-workspace')
    return containerWorkspaceAbilities(user.permissions, user.isPlatformAdmin).open
      ? containerWorkspaceViewerHref(target.id)
      : null
  if (target.kind === 'managed')
    return withQuery(pagePath('/viewer/devices/[id]', { id: run.targetDeviceId }), new URLSearchParams({ run: run.id }))
  return run.targetAttachmentId ? externalDeviceViewerHref(run.targetDeviceId, run.targetAttachmentId) : null
}

export async function executeShortcut(
  user: ShortcutUser,
  shortcut: WorkflowShortcutInput,
  shortcutInvocation: Invocation,
  reviewed?: ReviewedShortcutInputs
): Promise<ShortcutRunResult> {
  const { workflow, input } = await resolveShortcut(user, shortcut, true)
  const option: RunnableAutomationOption = {
    id: workflow.id,
    name: workflow.name,
    machineInputs: workflow.machineInputs,
    inputs: valueInputs(workflow.definition.spec.inputs),
    inputRevision: workflow.inputRevision ?? 0,
    configuredSecrets: workflow.configuredSecrets
  }
  const settings = shortcut.inputSettings
  const staleSettings = settings !== undefined && settings.revision !== option.inputRevision
  const saved = staleSettings ? {} : (settings?.textValues ?? {})
  const attachmentId = 'attachmentId' in input ? input.attachmentId : undefined
  // A changed schema or attachment invalidates the entire reviewed draft, including typed secrets.
  const needsReview = reviewed
    ? reviewed.inputRevision !== option.inputRevision || reviewed.attachmentId !== attachmentId
    : staleSettings || settings?.askBeforeRun || missingShortcutInputs(option, saved).length > 0
  if (needsReview) return { review: { workflow: option, values: saved, attachmentId } }
  const values = reviewed?.values ?? saved
  if (missingShortcutInputs(option, values).length)
    throw new PublicActionError('Complete the required workflow inputs before running.', { code: 'validation' })
  const run = await orchestratorAutomationsClient
    .run(user.ownerUserId, workflow.id, {
      ...input,
      shortcutInvocation,
      ...((option.inputs?.length || reviewed) && { inputRevision: option.inputRevision }),
      ...(Object.keys(values).length > 0 && { inputs: values })
    })
    .catch((error: unknown) => {
      throw containerRefusalError(error)
    })
  const { target } = shortcut
  const hosted = isDeviceShortcutTarget(target) ? null : target
  recordAutomationAudit(user.ownerUserId, 'automation.run', workflow.id, workflow.name, {
    runId: run.id,
    ...(hosted
      ? await targetAuditDetails(user, hosted, run.targetContainerId)
      : { targetDeviceId: run.targetDeviceId }),
    shortcutId: shortcutInvocation.shortcutId,
    shortcutRevision: shortcutInvocation.shortcutRevision
  })
  return {
    runId: run.id,
    viewerHref: shortcutViewerHref(user, shortcut, run),
    ...(hosted && {
      runHref: hasPermission(user.permissions, 'automations:manage') ? workflowTraceHref(workflow.id, run.id) : null
    })
  }
}
