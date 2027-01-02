import { machineKeyIssue, resourceInputs, valueInputs } from '@rebroid/core/automation/workflow-inputs'
import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { externalDeviceViewerHref } from '@/shared/model/applications/external-device-links'
import { containerWorkspaceViewerHref } from '@/shared/model/machines/container-workspace'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { virtualMachineFullPageHref } from '@/shared/model/machines/virtual-machine-links'
import { isLocalDockerHost, localDockerHostId } from '@/shared/model/platform/docker-host'
import { missingShortcutInputs } from '@/shared/model/shortcut-inputs'
import { isDeviceShortcutTarget } from '@/shared/model/shortcut-target'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { containerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'
import { hasPermission } from '@/shared/permissions/permissions'
import { canOpenVmConsole } from '@/shared/permissions/vm-console'
import { orchestratorAppCatalogClient } from '../applications/catalog-client'
import { containerWorkspacesClient } from '../container-workspaces/client'
import { requireFeature } from '../features'
import { orchestratorPlatformClient } from '../platform/client'
import { orchestratorVirtualMachinesClient } from '../virtual-machines/client'
import { assertAutomationPermission, recordAutomationAudit, type requireAutomationUser } from './action-helpers'
import { orchestratorAutomationsClient } from './client'
import { machineRefusalError, pickedContainerError, unreadContainersError } from './run-refusal'
import { admitStart } from './start-admission'
import { targetAuditDetails } from './target-audit'
import type { AutomationRun, RunAutomationInput, RunnableAutomationOption } from '@/shared/contracts/automation'
import type {
  ReviewedShortcutInputs,
  ShortcutRunResult,
  WorkflowShortcutInput
} from '@/shared/contracts/workflow-shortcut'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'

type ShortcutUser = Awaited<ReturnType<typeof requireAutomationUser>>
type Target = WorkflowShortcutInput['target']
type DeviceTarget = Extract<Target, { targetDeviceId: string }>
type HostedTarget = Exclude<Target, DeviceTarget | { kind: 'none' }>
type DeviceChoiceKey = 'startPolicy' | 'profileMode' | 'profileName' | 'useCurrentProfile'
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

/** The machine that is not a device. Null for a device, and without a machine. */
const hostedOf = (target: Target): HostedTarget | null =>
  isDeviceShortcutTarget(target) || target.kind === 'none' ? null : target

const hostedTargetName = (user: ShortcutUser, target: HostedTarget) => {
  if (target.kind === 'virtual-machine') return ownVirtualMachineName(user, target)
  return target.kind === 'container-workspace'
    ? ownContainerWorkspaceName(user, target.id)
    : workflowContainerName(target)
}

/** The container that a shortcut is saved for. It has to be the one that was picked. */
async function workflowContainerName({ name, id, hostId = localDockerHostId }: Extract<Target, { kind: 'container' }>) {
  await requireFeature('feature.docker', 'api')
  const { containers, failure } = await orchestratorPlatformClient.listWorkflowContainers()
  const container = containers.find(item => item.hostId === hostId && item.name === name)
  if (!container && isLocalDockerHost(hostId) && failure !== null) throw unreadContainersError(failure)
  // An agent without any container is rare, and one that is away has none to show.
  if (!isLocalDockerHost(hostId) && !containers.some(item => item.hostId === hostId)) throw unreadContainersError()
  if (!container) throw pickedContainerError('containerLost')
  if (id && container.id !== id) throw pickedContainerError('containerReplaced')
  return name
}

/** The managed device that a shortcut is saved for, while the account still has it. */
async function ownDeviceName(user: ShortcutUser, id: string) {
  const apps = await orchestratorAppCatalogClient.listApplicationSummaries(user.ownerUserId, { applicationIds: [id] })
  const app = apps.find(item => item.id === id && item.ownerUserId === user.ownerUserId)
  if (!app || app.currentStatus === 'removed' || app.currentStatus === 'removing') throw unavailableTarget()
  return app.name
}

/** The machine as a start names it, and what it chooses for a device. */
const startOf = (
  target: Target
): { target: WorkflowTargetRef | null; device?: Pick<RunAutomationInput, DeviceChoiceKey> } => {
  if (target.kind === 'none') return { target: null }
  if (!isDeviceShortcutTarget(target)) return { target }
  const device = { kind: 'device', id: target.targetDeviceId } as const
  if (target.kind === 'external') return { target: device }
  const { profile, startPolicy } = target
  return {
    target: device,
    device: {
      startPolicy,
      ...(profile.binding === 'pinned'
        ? { profileMode: profile.profileMode, profileName: profile.profileName }
        : { useCurrentProfile: true })
    }
  }
}

/** Reads the workflow once the account may run it on the target. A shortcut that is saved also needs the target's name. */
async function resolveShortcut(
  user: ShortcutUser,
  { automationId, target }: WorkflowShortcutInput,
  by: 'editor' | 'plan'
) {
  assertAutomationPermission(user, 'automations:run')
  // Before the admission, which tells less about a device that is gone.
  const deviceName = target.kind === 'managed' ? await ownDeviceName(user, target.targetDeviceId) : undefined
  const start = startOf(target)
  const { workflow, connected, attachmentId } = await admitStart(user, { workflowId: automationId, ...start, by })
  // A connected device is no longer reached as a managed one, and the other way around.
  if (isDeviceShortcutTarget(target) && Boolean(connected) !== (target.kind === 'external')) throw unavailableTarget()
  return { workflow, attachmentId, device: start.device, deviceName: connected?.name ?? deviceName }
}

export async function validateShortcutExecution(user: ShortcutUser, shortcut: WorkflowShortcutInput) {
  const { target } = shortcut
  const hasNoViewer = target.kind === 'container' || target.kind === 'none'
  if (hasNoViewer && shortcut.presentation === 'open-viewer-on-success')
    throw new PublicActionError(
      target.kind === 'none' ? 'Without a machine there is no viewer to open.' : 'A container has no viewer to open.',
      { code: 'validation', status: 400 }
    )
  const { workflow, deviceName } = await resolveShortcut(user, shortcut, 'plan')
  const hosted = hostedOf(target)
  const targetName = hosted ? await hostedTargetName(user, hosted) : (deviceName ?? '')
  const settings = shortcut.inputSettings
  if (settings) {
    if (settings.revision !== (workflow.inputRevision ?? 0))
      throw new PublicActionError('Workflow inputs changed. Reopen this shortcut and review the current fields.', {
        code: 'conflict',
        status: 409
      })
    const machineIssue = machineKeyIssue(workflow.definition.spec.inputs, settings.textValues)
    if (machineIssue) throw new PublicActionError(machineIssue, { code: 'validation' })
    const { inputs } = workflow.definition.spec
    const savable = new Set(
      [...valueInputs(inputs).filter(input => input.type === 'text'), ...resourceInputs(inputs)].map(({ key }) => key)
    )
    if (Object.keys(settings.textValues).some(key => !savable.has(key))) {
      throw new PublicActionError('Only declared inputs can be saved in a shortcut, and no secrets.', {
        code: 'validation'
      })
    }
  }
  return { targetName, workflowName: workflow.name }
}

/** What opens after a successful run: the screen of the machine, if it has one and the account may see it. */
function shortcutViewerHref(user: ShortcutUser, { presentation, target }: WorkflowShortcutInput, run: AutomationRun) {
  if (presentation !== 'open-viewer-on-success' || target.kind === 'container' || target.kind === 'none') return null
  if (target.kind === 'virtual-machine')
    return canOpenVmConsole(user.permissions) ? virtualMachineFullPageHref(target.hostId, target.uuid) : null
  if (target.kind === 'container-workspace')
    return containerWorkspaceAbilities(user.permissions, user.isPlatformAdmin).open
      ? containerWorkspaceViewerHref(target.id)
      : null
  if (run.targetDeviceId === undefined) return null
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
  const { target } = shortcut
  const hosted = hostedOf(target)
  const { workflow, attachmentId, device } = await resolveShortcut(user, shortcut, 'editor')
  const option: RunnableAutomationOption = {
    id: workflow.id,
    name: workflow.name,
    machineInputs: workflow.machineInputs,
    inputs: valueInputs(workflow.definition.spec.inputs),
    resourceInputs: resourceInputs(workflow.definition.spec.inputs),
    inputRevision: workflow.inputRevision ?? 0,
    configuredSecrets: workflow.configuredSecrets
  }
  const settings = shortcut.inputSettings
  const staleSettings = settings !== undefined && settings.revision !== option.inputRevision
  const saved = staleSettings ? {} : (settings?.textValues ?? {})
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
      ...(isDeviceShortcutTarget(target) && { targetDeviceId: target.targetDeviceId, ...device }),
      ...(hosted && { target: hosted }),
      ...(attachmentId && { attachmentId }),
      shortcutInvocation,
      ...((option.inputs?.length || option.resourceInputs?.length || reviewed) && {
        inputRevision: option.inputRevision
      }),
      ...(Object.keys(values).length > 0 && { inputs: values })
    })
    .catch((error: unknown) => {
      throw machineRefusalError(error)
    })
  recordAutomationAudit(user.ownerUserId, 'automation.run', workflow.id, workflow.name, {
    runId: run.id,
    ...(hosted && (await targetAuditDetails(user, hosted, run.targetContainerId))),
    ...(run.targetDeviceId !== undefined && !hosted && { targetDeviceId: run.targetDeviceId }),
    shortcutId: shortcutInvocation.shortcutId,
    shortcutRevision: shortcutInvocation.shortcutRevision
  })
  return {
    runId: run.id,
    viewerHref: shortcutViewerHref(user, shortcut, run),
    ...(!isDeviceShortcutTarget(target) && {
      runHref: hasPermission(user.permissions, 'automations:manage') ? workflowTraceHref(workflow.id, run.id) : null
    })
  }
}
