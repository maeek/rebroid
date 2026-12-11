'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { parseActionInput } from '@/server/actions/validated-action'
import { PublicActionError } from '@/server/errors/public-action-error'
import { OrchestratorRequestError } from '../request'
import {
  assertAutomationPermission,
  requireRunnableWorkflow,
  assertRunProfilePermission,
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
  runWorkflowInput,
  shortcutOnlyRunMessage,
  suggestAdHocAiPromptsInput
} from './action-input'
import { orchestratorAutomationsClient } from './client'
import type {
  RunAdHocAiAutomationInput,
  RunAutomationInput,
  SuggestAdHocAiPromptsInput
} from '@/shared/contracts/automation'

export const runAutomationAction = async (workflowId: string, request: RunAutomationInput) => {
  const { id, input } = parseActionInput(
    z.object({ id: automationId, input: runWorkflowInput }),
    { id: workflowId, input: request },
    { fieldMessages: { 'input.shortcutInvocation': shortcutOnlyRunMessage } }
  )
  const user = await requireAutomationUser('automations:run')
  const automation = await requireRunnableWorkflow(user, id, input, { manualRun: true })
  const run = await orchestratorAutomationsClient.run(user.ownerUserId, id, input).catch((error: unknown) => {
    if (
      error instanceof OrchestratorRequestError &&
      error.status === 409 &&
      error.details?.code === 'workflow_inputs_changed'
    ) {
      return { staleInputs: true } as const
    }
    throw error
  })
  if ('staleInputs' in run) return run
  revalidatePath('/automations')
  revalidatePath(`/automations/${id}`)
  recordAutomationAudit(user.ownerUserId, 'automation.run', automation.id, automation.name, {
    runId: run.id,
    targetDeviceId: run.targetDeviceId,
    targetProfileMode: run.targetProfileMode,
    targetProfileName: run.targetProfileName
  })
  return run
}

export const runAdHocAiAutomationAction = async (request: RunAdHocAiAutomationInput) => {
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
  revalidatePath('/automations')
  recordAutomationAudit(user.ownerUserId, 'automation.ai.run', run.automationId, 'Ad-hoc AI automation', {
    runId: run.id,
    targetDeviceId: run.targetDeviceId,
    rawShellPolicy: rawShellRequested ? 'allowlisted' : 'deny'
  })
  return run
}

export const suggestAdHocAiPromptsAction = async (request: SuggestAdHocAiPromptsInput) => {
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
}

export const cancelAutomationRunAction = async (requestedRunId: string) => {
  const { runId } = parseActionInput(z.object({ runId: automationId }), { runId: requestedRunId })
  const user = await requireAutomationUser('automations:run')
  const run = await orchestratorAutomationsClient.cancelRun(user.ownerUserId, runId)
  revalidatePath('/automations')
  revalidatePath(`/automations/${run.automationId}`)
  return run
}

export const listAdHocAiAutomationRunHistoryAction = async (
  requestedTargetDeviceId: string,
  requestedLimit = 20,
  requestedAttachmentId?: string
) => {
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
}

export const clearAdHocAiAutomationRunsAction = async (
  requestedTargetDeviceId: string,
  requestedAttachmentId?: string
) => {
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
}
