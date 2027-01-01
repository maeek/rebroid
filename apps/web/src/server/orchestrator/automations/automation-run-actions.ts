'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { serverAction } from '@/server/actions/server-action'
import { PublicActionError } from '@/server/errors/public-action-error'
import { pagePath } from '@/shared/navigation/path'
import { OrchestratorRequestError } from '../request'
import {
  assertAutomationPermission,
  assertRunProfilePermission,
  assertDeviceCommand,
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
  runOnMachineInput,
  runWorkflowInput,
  workflowDraftYaml,
  shortcutOnlyRunMessage,
  suggestAdHocAiPromptsInput
} from './action-input'
import { orchestratorAutomationsClient } from './client'
import { machineRefusalError } from './run-refusal'
import { admitDeviceAgent, admitStart } from './start-admission'
import { startSteps } from './step-runs'
import { targetAuditDetails } from './target-audit'

type AutomationUser = Awaited<ReturnType<typeof requireAutomationUser>>

const requireAiUser = async () => {
  const user = await requireAutomationUser('automations:run')
  assertAutomationPermission(user, 'automations:run-ai')
  return user
}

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
    throw machineRefusalError(error)
  })

/** Running unsaved changes needs editing as well as running. */
const readDraftDefinition = async (user: AutomationUser, yaml: string) => {
  assertAutomationPermission(user, 'automations:manage')
  const validation = await orchestratorAutomationsClient.validateYaml(yaml)
  if (!validation.definition) {
    throw new PublicActionError(validation.errors[0] ?? 'Fix the workflow before testing it.', { code: 'validation' })
  }
  return validation.definition
}

export const runAutomationAction = serverAction({
  access: () => requireAutomationUser('automations:run'),
  input: z.strictObject({ id: automationId, input: runWorkflowInput }),
  invalid: { fieldMessages: { 'input.shortcutInvocation': shortcutOnlyRunMessage } },
  failure: 'Workflow could not be started.',
  run: async ({ id, input }, user) => {
    const { workflow: automation } = await admitStart(user, {
      workflowId: id,
      target: { kind: 'device', id: input.targetDeviceId },
      device: input,
      by: 'person'
    })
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
  }
})

/**
 * Runs a workflow from its editor, and keeps the editor open. With a draft, it runs the editor's unsaved YAML once in
 * place of the stored definition, which does not change; that needs editing as well as running, and the draft's own
 * steps are checked against the account's permissions. An external device runs on its current verified connection.
 */
export const runAutomationFromEditorAction = serverAction({
  access: () => requireAutomationUser('automations:run'),
  input: z.strictObject({ id: automationId, input: runWorkflowInput, yaml: workflowDraftYaml.optional() }),
  invalid: { fieldMessages: { 'input.shortcutInvocation': shortcutOnlyRunMessage } },
  failure: 'Workflow could not be started.',
  run: async ({ id, input, yaml }, user) => {
    const definition = yaml === undefined ? undefined : await readDraftDefinition(user, yaml)
    const { workflow: automation, attachmentId } = await admitStart(user, {
      workflowId: id,
      target: { kind: 'device', id: input.targetDeviceId },
      device: input,
      by: 'editor',
      draft: definition
    })
    const run = await requestRun(user.ownerUserId, id, {
      ...input,
      ...(attachmentId && { attachmentId }),
      ...(yaml !== undefined && { draftYaml: yaml })
    })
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
  }
})

/**
 * Runs a workflow on a machine that is not a device, or one that needs no machine, or the editor's unsaved YAML in its place. The orchestrator
 * decides whether the machine is there for the account and whether its feature is on; here the account and the steps
 * are checked for this kind of machine.
 */
export const runOnMachineAction = serverAction({
  access: () => requireAutomationUser('automations:run'),
  input: z.strictObject({ id: automationId, input: runOnMachineInput, yaml: workflowDraftYaml.optional() }),
  failure: 'Workflow could not be started.',
  run: async ({ id, input, yaml }, user) => {
    const definition = yaml === undefined ? undefined : await readDraftDefinition(user, yaml)
    const { workflow: automation } = await admitStart(user, {
      workflowId: id,
      target: input.target ?? null,
      by: 'person',
      draft: definition
    })
    const run = await requestRun(user.ownerUserId, id, {
      ...input,
      ...(yaml !== undefined && { draftYaml: yaml })
    })
    if ('staleInputs' in run) return run
    revalidatePath(pagePath('/automations/workflows'))
    revalidatePath(pagePath('/automations/workflows/[id]', { id }))
    recordAutomationAudit(user.ownerUserId, 'automation.run', automation.id, automation.name, {
      runId: run.id,
      ...(yaml !== undefined && { draft: true }),
      ...(await targetAuditDetails(user, input.target, run.targetContainerId))
    })
    return run
  }
})

/**
 * Tries one workflow step on a running device, a virtual machine or a container workspace. Like a draft test run it
 * needs editing as well as running. The step is checked against the account's command permissions, and it never starts
 * the device or picks a profile.
 */
export const runAutomationStepAction = serverAction({
  access: async () => {
    const user = await requireAutomationUser('automations:run')
    assertAutomationPermission(user, 'automations:manage')
    return user
  },
  input: runAutomationStepInput,
  failure: 'Workflow step could not be started.',
  run: async (input, user) => {
    const { uses, with: stepInput, timeoutMs, ...machine } = input
    const run = await startSteps(user, machine, [{ uses, with: stepInput, timeoutMs }])
    recordAutomationAudit(user.ownerUserId, 'automation.step.run', run.automationId, 'Step trial', {
      runId: run.id,
      uses: input.uses,
      ...('target' in input ? await targetAuditDetails(user, input.target) : { targetDeviceId: run.targetDeviceId })
    })
    return run
  }
})

export const runAdHocAiAutomationAction = serverAction({
  access: requireAiUser,
  input: runAdHocAiInput,
  failure: 'AI automation could not start.',
  run: async (input, user) => {
    if (input.startPolicy === 'start-if-needed') {
      assertAutomationPermission(user, 'applications:start')
      assertRunProfilePermission(user, input)
    }
    const rawShellRequested = input.rawShellPolicy === 'allowlisted'
    if (rawShellRequested) assertRawShellPermission(user, await orchestratorAutomationsClient.listCommands())
    const offer = await admitDeviceAgent(user, input.targetDeviceId, input.attachmentId)
    await assertDeviceCommand(user, offer, 'ai.run')
    if (offer === 'external-device') {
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
    const capabilities = await listPermittedDefaultAiCapabilities(user, offer)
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
  }
})

export const suggestAdHocAiPromptsAction = serverAction({
  access: requireAiUser,
  input: suggestAdHocAiPromptsInput,
  failure: 'Prompt suggestions could not be generated.',
  run: async (input, user) => {
    const offer = await admitDeviceAgent(user, input.targetDeviceId, input.attachmentId)
    await assertDeviceCommand(user, offer, 'ai.run')
    return orchestratorAutomationsClient.suggestAdHocAiPrompts(user.ownerUserId, {
      ...input,
      allowedTools: await listPermittedDefaultAiCapabilities(user, offer)
    })
  }
})

export const cancelAutomationRunAction = serverAction({
  access: () => requireAutomationUser('automations:run'),
  input: automationId,
  failure: 'Workflow run could not be canceled.',
  run: async (runId, user) => {
    const run = await orchestratorAutomationsClient.cancelRun(user.ownerUserId, runId)
    revalidatePath(pagePath('/automations/workflows'))
    revalidatePath(pagePath('/automations/workflows/[id]', { id: run.automationId }))
    return run
  }
})

export const listAdHocAiAutomationRunHistoryAction = serverAction({
  access: requireAiUser,
  input: adHocRunTarget.extend({ limit: z.int().min(1).max(100).default(20) }),
  failure: 'AI conversation could not be loaded.',
  run: async ({ targetDeviceId, limit, attachmentId }, user) => {
    await admitDeviceAgent(user, targetDeviceId, attachmentId)
    return attachmentId
      ? orchestratorAutomationsClient.listAdHocAiRunHistory(user.ownerUserId, targetDeviceId, limit, attachmentId)
      : orchestratorAutomationsClient.listAdHocAiRunHistory(user.ownerUserId, targetDeviceId, limit)
  }
})

export const clearAdHocAiAutomationRunsAction = serverAction({
  access: requireAiUser,
  input: adHocRunTarget,
  failure: 'AI conversation could not be cleared.',
  run: async ({ targetDeviceId, attachmentId }, user) => {
    await admitDeviceAgent(user, targetDeviceId, attachmentId)
    return attachmentId
      ? orchestratorAutomationsClient.clearAdHocAiRuns(user.ownerUserId, targetDeviceId, attachmentId)
      : orchestratorAutomationsClient.clearAdHocAiRuns(user.ownerUserId, targetDeviceId)
  }
})
