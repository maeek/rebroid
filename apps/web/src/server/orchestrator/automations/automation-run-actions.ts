'use server'

import { AUTOMATION_API_VERSION, AUTOMATION_KIND } from '@rebroid/core/automation/definition'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { PublicActionError } from '@/server/errors/public-action-error'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { pagePath } from '@/shared/navigation/path'
import { OrchestratorRequestError } from '../request'
import {
  assertAutomationPermission,
  requireRunnableWorkflow,
  assertRunProfilePermission,
  assertDefinitionPermissions,
  assertTargetApplication,
  assertExternalCommandPermission,
  assertCurrentExternalAttachment,
  assertRawShellPermission,
  listPermittedDefaultAiCapabilities,
  recordAutomationAudit,
  requireAutomationUser
} from './action-helpers'
import {
  adHocRunTarget,
  automationId,
  runAdHocAiInput,
  runAutomationStepInput,
  runOnVirtualMachineInput,
  runWorkflowInput,
  workflowDraftYaml,
  shortcutOnlyRunMessage,
  suggestAdHocAiPromptsInput
} from './action-input'
import { orchestratorAutomationsClient } from './client'
import { readVisibleVirtualMachines } from './workflow-device-options'
import type {
  RunAdHocAiAutomationInput,
  RunAutomationInput,
  RunAutomationStepInput,
  RunOnVirtualMachineInput,
  SuggestAdHocAiPromptsInput
} from '@/shared/contracts/automation'
import type { AutomationDefinition } from '@rebroid/core/automation/definition'

type AutomationUser = Awaited<ReturnType<typeof requireAutomationUser>>

/** Requests a run. Inputs that changed since the form was read are an answer, so the form can ask for them again. */
const requestRun = (ownerUserId: string, id: string, input: Parameters<typeof orchestratorAutomationsClient.run>[2]) =>
  orchestratorAutomationsClient.run(ownerUserId, id, input).catch((error: unknown) => {
    if (
      error instanceof OrchestratorRequestError &&
      error.status === 409 &&
      error.details?.code === 'workflow_inputs_changed'
    ) {
      return { staleInputs: true } as const
    }
    throw error
  })

/** The machine's name for the activity log. The run has started, so a failed read leaves the name out. */
const virtualMachineLabel = async (user: AutomationUser, { hostId, uuid }: RunOnVirtualMachineInput['target']) => {
  const visible = await readVisibleVirtualMachines(user)
  const machine = visible?.machines.find(item => item.hostId === hostId && item.uuid === uuid)
  return machine && virtualMachineName(machine)
}

/** Running unsaved changes needs editing as well as running. */
const readDraftDefinition = async (user: AutomationUser, yaml: string) => {
  assertAutomationPermission(user, 'automations:manage')
  const validation = await orchestratorAutomationsClient.validateYaml(yaml)
  if (!validation.definition) {
    throw new PublicActionError(validation.errors[0] ?? 'Fix the workflow before testing it.', { code: 'validation' })
  }
  return validation.definition
}

export const runAutomationAction = async (workflowId: string, request: RunAutomationInput) =>
  runSafeAction(
    async () => {
      const { id, input } = parseActionInput(
        z.object({ id: automationId, input: runWorkflowInput }),
        { id: workflowId, input: request },
        { fieldMessages: { 'input.shortcutInvocation': shortcutOnlyRunMessage } }
      )
      const user = await requireAutomationUser('automations:run')
      const automation = await requireRunnableWorkflow(user, id, input, { manualRun: true })
      const run = await requestRun(user.ownerUserId, id, input)
      if ('staleInputs' in run) return run
      revalidatePath(pagePath('/automations/workflows'))
      revalidatePath(pagePath('/automations/workflows/[id]', { id }))
      recordAutomationAudit(user.ownerUserId, 'automation.run', automation.id, automation.name, {
        runId: run.id,
        targetDeviceId: run.targetDeviceId,
        targetProfileMode: run.targetProfileMode,
        targetProfileName: run.targetProfileName
      })
      return run
    },
    { fallbackMessage: 'Workflow could not be started.', logLabel: 'Run workflow failed' }
  )

/**
 * Runs a workflow from its editor, and keeps the editor open. With a draft, it runs the editor's unsaved YAML once in
 * place of the stored definition, which does not change; that needs editing as well as running, and the draft's own
 * steps are checked against the account's permissions. An external device runs on its current verified connection.
 */
export const runAutomationFromEditorAction = async (workflowId: string, request: RunAutomationInput, draft?: string) =>
  runSafeAction(
    async () => {
      const { id, input, yaml } = parseActionInput(
        z.object({ id: automationId, input: runWorkflowInput, yaml: workflowDraftYaml.optional() }),
        { id: workflowId, input: request, yaml: draft },
        { fieldMessages: { 'input.shortcutInvocation': shortcutOnlyRunMessage } }
      )
      const user = await requireAutomationUser('automations:run')
      const definition = yaml === undefined ? undefined : await readDraftDefinition(user, yaml)
      const external = await assertTargetApplication(input.targetDeviceId)
      const readyAttachment = external?.connection.state === 'ready' ? external.connection.attachmentId : null
      const target =
        readyAttachment && input.attachmentId === undefined ? { ...input, attachmentId: readyAttachment } : input
      const automation = await requireRunnableWorkflow(user, id, target, { manualRun: true, definition })
      const run = await requestRun(user.ownerUserId, id, { ...target, ...(yaml !== undefined && { draftYaml: yaml }) })
      if ('staleInputs' in run) return run
      revalidatePath(pagePath('/automations/workflows/[id]', { id }))
      recordAutomationAudit(user.ownerUserId, 'automation.run', automation.id, automation.name, {
        runId: run.id,
        ...(yaml !== undefined && { draft: true }),
        targetDeviceId: run.targetDeviceId,
        targetProfileMode: run.targetProfileMode,
        targetProfileName: run.targetProfileName
      })
      return run
    },
    { fallbackMessage: 'Workflow could not be started.', logLabel: 'Run workflow from editor failed' }
  )

/**
 * Runs a workflow on a virtual machine, or the editor's unsaved YAML in its place. The orchestrator decides whether the
 * account owns the machine and whether its feature is on; here the steps are checked for this kind of machine.
 */
export const runOnVirtualMachineAction = async (
  workflowId: string,
  request: RunOnVirtualMachineInput,
  draft?: string
) =>
  runSafeAction(
    async () => {
      const { id, input, yaml } = parseActionInput(
        z.object({ id: automationId, input: runOnVirtualMachineInput, yaml: workflowDraftYaml.optional() }),
        { id: workflowId, input: request, yaml: draft }
      )
      const user = await requireAutomationUser('automations:run')
      assertAutomationPermission(user, 'virtual-machines:view')
      const draftDefinition = yaml === undefined ? undefined : await readDraftDefinition(user, yaml)
      const automation = await orchestratorAutomationsClient.get(user.ownerUserId, id)
      await assertDefinitionPermissions(user, draftDefinition ?? automation.definition, 'virtual-machine')
      const run = await requestRun(user.ownerUserId, id, { ...input, ...(yaml !== undefined && { draftYaml: yaml }) })
      if ('staleInputs' in run) return run
      revalidatePath(pagePath('/automations/workflows'))
      revalidatePath(pagePath('/automations/workflows/[id]', { id }))
      recordAutomationAudit(user.ownerUserId, 'automation.run', automation.id, automation.name, {
        runId: run.id,
        ...(yaml !== undefined && { draft: true }),
        targetKind: run.targetKind,
        targetHostId: run.targetHostId,
        targetDeviceId: run.targetDeviceId,
        targetName: await virtualMachineLabel(user, input.target)
      })
      return run
    },
    { fallbackMessage: 'Workflow could not be started.', logLabel: 'Run workflow on a virtual machine failed' }
  )

/**
 * Tries one workflow step on a running device. Like a draft test run it needs editing as well as running, and the step
 * is checked against the account's command permissions; it never starts the device or picks a profile.
 */
export const runAutomationStepAction = async (request: RunAutomationStepInput) =>
  runSafeAction(
    async () => {
      const input = parseActionInput(runAutomationStepInput, request)
      const user = await requireAutomationUser('automations:run')
      assertAutomationPermission(user, 'automations:manage')
      const external = await assertTargetApplication(input.targetDeviceId)
      assertCurrentExternalAttachment(external, input.attachmentId)
      const definition: AutomationDefinition = {
        apiVersion: AUTOMATION_API_VERSION,
        kind: AUTOMATION_KIND,
        metadata: { name: 'Step trial' },
        spec: {
          inputs: [{ key: 'machine', type: 'android', required: true }],
          steps: [{ id: 'step', uses: input.uses, with: input.with }]
        }
      }
      if (input.uses === 'ai.run') {
        throw new PublicActionError('Try AI steps from the device agent instead.', { code: 'validation' })
      }
      await assertDefinitionPermissions(user, definition, external ? 'external' : undefined)
      const run = await orchestratorAutomationsClient.runStep(user.ownerUserId, input)
      recordAutomationAudit(user.ownerUserId, 'automation.step.run', run.automationId, 'Step trial', {
        runId: run.id,
        uses: input.uses,
        targetDeviceId: run.targetDeviceId
      })
      return run
    },
    { fallbackMessage: 'Workflow step could not be started.', logLabel: 'Run workflow step failed' }
  )

export const runAdHocAiAutomationAction = async (request: RunAdHocAiAutomationInput) =>
  runSafeAction(
    async () => {
      const input = parseActionInput(runAdHocAiInput, request)
      const user = await requireAutomationUser('automations:run')
      assertAutomationPermission(user, 'automations:run-ai')
      if (input.startPolicy === 'start-if-needed') {
        assertAutomationPermission(user, 'applications:start')
        assertRunProfilePermission(user, input)
      }
      const rawShellRequested = input.rawShellPolicy === 'allowlisted'
      if (rawShellRequested) assertRawShellPermission(user, await orchestratorAutomationsClient.listCommands())
      const external = await assertTargetApplication(input.targetDeviceId)
      assertCurrentExternalAttachment(external, input.attachmentId)
      if (external) {
        assertExternalCommandPermission(user, 'ai.run')
        if (
          input.startPolicy === 'start-if-needed' ||
          input.profileMode ||
          input.profileName ||
          input.rawShellPolicy === 'allowlisted'
        ) {
          throw new PublicActionError('External device AI uses the verified connection and its typed tools.', {
            code: 'validation'
          })
        }
      }
      const capabilities = external
        ? await listPermittedDefaultAiCapabilities(user, true)
        : await listPermittedDefaultAiCapabilities(user)
      const run = await orchestratorAutomationsClient.runAdHocAi(user.ownerUserId, {
        ...input,
        capabilities,
        rawShellPolicy: rawShellRequested ? 'allowlisted' : 'deny'
      })
      revalidatePath(pagePath('/automations/workflows'))
      recordAutomationAudit(user.ownerUserId, 'automation.ai.run', run.automationId, 'Ad-hoc AI automation', {
        runId: run.id,
        targetDeviceId: run.targetDeviceId,
        rawShellPolicy: rawShellRequested ? 'allowlisted' : 'deny'
      })
      return run
    },
    { fallbackMessage: 'AI automation could not start.', logLabel: 'Run AI automation failed' }
  )

export const suggestAdHocAiPromptsAction = async (request: SuggestAdHocAiPromptsInput) =>
  runSafeAction(
    async () => {
      const input = parseActionInput(suggestAdHocAiPromptsInput, request)
      const user = await requireAutomationUser('automations:run')
      assertAutomationPermission(user, 'automations:run-ai')
      const external = await assertTargetApplication(input.targetDeviceId)
      assertCurrentExternalAttachment(external, input.attachmentId)
      if (external) {
        assertExternalCommandPermission(user, 'ai.run')
      }
      return orchestratorAutomationsClient.suggestAdHocAiPrompts(user.ownerUserId, {
        ...input,
        allowedTools: external
          ? await listPermittedDefaultAiCapabilities(user, true)
          : await listPermittedDefaultAiCapabilities(user)
      })
    },
    { fallbackMessage: 'Prompt suggestions could not be generated.', logLabel: 'Suggest AI prompts failed' }
  )

export const cancelAutomationRunAction = async (requestedRunId: string) =>
  runSafeAction(
    async () => {
      const { runId } = parseActionInput(z.object({ runId: automationId }), { runId: requestedRunId })
      const user = await requireAutomationUser('automations:run')
      const run = await orchestratorAutomationsClient.cancelRun(user.ownerUserId, runId)
      revalidatePath(pagePath('/automations/workflows'))
      revalidatePath(pagePath('/automations/workflows/[id]', { id: run.automationId }))
      return run
    },
    { fallbackMessage: 'Workflow run could not be canceled.', logLabel: 'Cancel workflow run failed' }
  )

export const listAdHocAiAutomationRunHistoryAction = async (
  requestedTargetDeviceId: string,
  requestedLimit = 20,
  requestedAttachmentId?: string
) =>
  runSafeAction(
    async () => {
      const { targetDeviceId, limit, attachmentId } = parseActionInput(
        adHocRunTarget.extend({ limit: z.int().min(1).max(100) }),
        { targetDeviceId: requestedTargetDeviceId, limit: requestedLimit, attachmentId: requestedAttachmentId }
      )
      const user = await requireAutomationUser('automations:run')
      assertAutomationPermission(user, 'automations:run-ai')
      const external = await assertTargetApplication(targetDeviceId)
      assertCurrentExternalAttachment(external, attachmentId)
      return attachmentId
        ? orchestratorAutomationsClient.listAdHocAiRunHistory(user.ownerUserId, targetDeviceId, limit, attachmentId)
        : orchestratorAutomationsClient.listAdHocAiRunHistory(user.ownerUserId, targetDeviceId, limit)
    },
    { fallbackMessage: 'AI conversation could not be loaded.', logLabel: 'List AI run history failed' }
  )

export const clearAdHocAiAutomationRunsAction = async (
  requestedTargetDeviceId: string,
  requestedAttachmentId?: string
) =>
  runSafeAction(
    async () => {
      const { targetDeviceId, attachmentId } = parseActionInput(adHocRunTarget, {
        targetDeviceId: requestedTargetDeviceId,
        attachmentId: requestedAttachmentId
      })
      const user = await requireAutomationUser('automations:run')
      assertAutomationPermission(user, 'automations:run-ai')
      const external = await assertTargetApplication(targetDeviceId)
      assertCurrentExternalAttachment(external, attachmentId)
      return attachmentId
        ? orchestratorAutomationsClient.clearAdHocAiRuns(user.ownerUserId, targetDeviceId, attachmentId)
        : orchestratorAutomationsClient.clearAdHocAiRuns(user.ownerUserId, targetDeviceId)
    },
    { fallbackMessage: 'AI conversation could not be cleared.', logLabel: 'Clear AI runs failed' }
  )
