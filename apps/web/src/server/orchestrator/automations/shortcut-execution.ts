import { machineInputs, valueInputs } from '@rebroid/core/automation/workflow-inputs'
import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { externalDeviceViewerHref } from '@/shared/model/applications/external-device-links'
import { missingShortcutInputs } from '@/shared/model/shortcut-inputs'
import { runsOnDevices } from '@/shared/model/workflows/workflow-machine'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { canTargetExternalDevice } from '@/shared/permissions/external-devices'
import { orchestratorAppCatalogClient } from '../applications/catalog-client'
import { externalDeviceClient } from '../external-devices/client'
import { requireFeature } from '../features'
import {
  assertAutomationPermission,
  assertDefinitionPermissions,
  assertRunProfilePermission,
  recordAutomationAudit,
  type requireAutomationUser
} from './action-helpers'
import { orchestratorAutomationsClient } from './client'
import type { RunAutomationInput, RunnableAutomationOption } from '@/shared/contracts/automation'
import type {
  ReviewedShortcutInputs,
  ShortcutRunResult,
  WorkflowShortcutInput
} from '@/shared/contracts/workflow-shortcut'

type ShortcutUser = Awaited<ReturnType<typeof requireAutomationUser>>
type Target = WorkflowShortcutInput['target']
type Invocation = NonNullable<RunAutomationInput['shortcutInvocation']>
const unavailableTarget = () =>
  new PublicActionError('This shortcut target is unavailable.', { code: 'not_found', status: 404 })

async function resolveTarget(user: ShortcutUser, target: Target, forRun: boolean) {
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
    resolveTarget(user, shortcut.target, forRun)
  ])
  await assertDefinitionPermissions(
    user,
    workflow.definition,
    shortcut.target.kind === 'external' ? 'external' : undefined
  )
  return { workflow, ...target }
}

export async function validateShortcutExecution(user: ShortcutUser, shortcut: WorkflowShortcutInput) {
  const { workflow, targetName } = await resolveShortcut(user, shortcut, false)
  if (!runsOnDevices(workflow))
    throw new PublicActionError('This workflow has steps that a device cannot run.', { code: 'validation' })
  const settings = shortcut.inputSettings
  if (settings) {
    if (settings.revision !== (workflow.inputRevision ?? 0))
      throw new PublicActionError('Workflow inputs changed. Reopen this shortcut and review the current fields.', {
        code: 'conflict',
        status: 409
      })
    const machine = machineInputs(workflow.definition.spec.inputs).find(({ key }) =>
      Object.hasOwn(settings.textValues, key)
    )
    if (machine)
      throw new PublicActionError(
        `"${machine.key}" is the machine of the run. Send it as target or targetDeviceId, not in inputs.`,
        { code: 'validation' }
      )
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
    runsOn: workflow.runsOn,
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
  const run = await orchestratorAutomationsClient.run(user.ownerUserId, workflow.id, {
    ...input,
    shortcutInvocation,
    ...((option.inputs?.length || reviewed) && { inputRevision: option.inputRevision }),
    ...(Object.keys(values).length > 0 && { inputs: values })
  })
  recordAutomationAudit(user.ownerUserId, 'automation.run', workflow.id, workflow.name, {
    runId: run.id,
    targetDeviceId: run.targetDeviceId,
    shortcutId: shortcutInvocation.shortcutId,
    shortcutRevision: shortcutInvocation.shortcutRevision
  })
  let viewerHref = null
  if (shortcut.presentation === 'open-viewer-on-success') {
    if (shortcut.target.kind === 'managed')
      viewerHref = withQuery(
        pagePath('/viewer/devices/[id]', { id: run.targetDeviceId }),
        new URLSearchParams({ run: run.id })
      )
    else if (run.targetAttachmentId) viewerHref = externalDeviceViewerHref(run.targetDeviceId, run.targetAttachmentId)
  }
  return { runId: run.id, viewerHref }
}
