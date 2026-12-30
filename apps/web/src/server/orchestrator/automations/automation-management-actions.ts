'use server'

import { AUTOMATION_DRAFT_PROMPT_MAX_LENGTH, type AutomationYamlDraft } from '@rebroid/core/automation/yaml-draft'
import { cutText } from '@rebroid/core/text/cut-text'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { PublicActionError } from '@/server/errors/public-action-error'
import { adHocAiRunPrompt, finalAiRunEvent } from '@/shared/model/ad-hoc-ai-run-events'
import { readAutomationDraftStream } from '@/shared/model/automation-draft/read-automation-draft-stream'
import { pagePath } from '@/shared/navigation/path'
import {
  assertAutomationPermission,
  assertDefinitionPermissions,
  assertExternalCommandPermission,
  listCommandsFor,
  recordAutomationAudit,
  requireAutomationUser,
  validatePermittedWorkflowYaml
} from './action-helpers'
import { aiModelSelection, automationId, workflowRevision, workflowSecretChanges, workflowYaml } from './action-input'
import { assertAssistantMay } from './assistant-rules'
import { orchestratorAutomationsClient } from './client'
import { openWorkflowDraft } from './workflow-draft'
import type { AutomationRunEvent, DraftAutomationYamlInput, SaveAutomationInput } from '@/shared/contracts/automation'

const workflowTarget = z.object({ id: automationId })
const optionalWorkflowTarget = z.object({ id: automationId.nullable() })
const draftFromRunInput = z.strictObject({ runId: automationId, ...aiModelSelection })

const draftFromStream = async (ownerUserId: string, input: DraftAutomationYamlInput): Promise<AutomationYamlDraft> => {
  const stream = await openWorkflowDraft(ownerUserId, input)
  const outcome = await readAutomationDraftStream(stream)
  if (outcome.type === 'draft.completed') return outcome.draft
  if (outcome.type === 'draft.failed') throw new Error(outcome.message)
  throw new Error(`AI draft needs more detail: ${outcome.question}`)
}

const eventLine = (event: AutomationRunEvent) => {
  const message = event.message.trim()
  const data = Object.keys(event.data).length > 0 ? ` data=${cutText(JSON.stringify(event.data), 1200)}` : ''
  return `- ${event.type}${event.stepId ? ` step=${event.stepId}` : ''}${message ? `: ${message}` : ''}${data}`
}

const promptFromAdHocRun = ({
  events,
  runId,
  targetDeviceId,
  external,
  targetProfileMode,
  targetProfileName
}: {
  events: AutomationRunEvent[]
  runId: string
  targetDeviceId: string
  external: boolean
  targetProfileMode: string | null
  targetProfileName: string | null
}) => {
  const userPrompt = adHocAiRunPrompt(events)
  const finalAnswer = finalAiRunEvent(events)?.message.trim()
  const usefulEvents = events
    .filter(event =>
      [
        'ai.tool.completed',
        'ai.tool.failed',
        'ai.plan.proposed',
        'ai.plan.updated',
        'ai.action.decided',
        'ai.perception.summary',
        'ai.perception.observed',
        'step.completed',
        'step.failed'
      ].includes(event.type)
    )
    .slice(-40)

  const context = [
    'Convert this successful Rebroid ad-hoc AI automation run into a reusable workflow.',
    'Use concrete automation commands. Do not use ai.run. Keep the workflow focused on the actions and checks that made the run succeed.',
    '',
    `Run id: ${runId}`,
    `Target device id: ${targetDeviceId}`,
    ...(external
      ? ['Target device kind: external ADB']
      : [
          `Target profile mode: ${targetProfileMode ?? 'default'}`,
          `Target profile name: ${targetProfileName ?? 'default'}`
        ]),
    '',
    `Original request:\n${cutText(userPrompt || 'Ad-hoc AI run', 8_000)}`,
    '',
    finalAnswer ? `Final assistant answer:\n${cutText(finalAnswer, 1_000)}` : '',
    '',
    'Draft a complete workflow YAML with a clear name, short description, and only concrete steps.',
    'Relevant run events:'
  ]
    .filter(Boolean)
    .join('\n')
  const evidence = usefulEvents.length
    ? usefulEvents.map(eventLine).join('\n')
    : '- No detailed tool events were recorded.'
  return cutText(`${context}\n${evidence}`, AUTOMATION_DRAFT_PROMPT_MAX_LENGTH)
}

export const draftWorkflowFromAdHocRunAction = async (request: {
  runId: string
  providerId?: string
  modelId?: string
  visionProviderId?: string
  visionModelId?: string
}) => {
  const { modelId, providerId, runId, visionModelId, visionProviderId } = parseActionInput(draftFromRunInput, request)
  const user = await requireAutomationUser('automations:manage')
  assertAutomationPermission(user, 'automations:run')
  assertAutomationPermission(user, 'automations:run-ai')
  const run = await orchestratorAutomationsClient.getRun(user.ownerUserId, runId)
  const external = run.targetKind === 'external'
  const on = external ? 'external-device' : 'device'
  if (external) await assertExternalCommandPermission(user, 'ai.run')
  if (run.status !== 'success') {
    throw new Error('Only successful AI runs can be saved as workflow drafts.')
  }
  const events = await orchestratorAutomationsClient.listRunConversationEvents(user.ownerUserId, runId)
  if (!adHocAiRunPrompt(events)) {
    throw new Error('This run does not contain an ad-hoc AI prompt.')
  }
  if (finalAiRunEvent(events)?.data.completed !== true) {
    throw new Error('Only completed AI tasks can be saved as workflow drafts.')
  }
  const draft = await draftFromStream(user.ownerUserId, {
    prompt: promptFromAdHocRun({
      events,
      runId: run.id,
      targetDeviceId: run.targetDeviceId,
      external,
      targetProfileMode: run.targetProfileMode,
      targetProfileName: run.targetProfileName
    }),
    providerId,
    modelId,
    visionProviderId,
    visionModelId,
    allowedTools: (await listCommandsFor(user, on)).map(command => command.uses)
  })
  await assertDefinitionPermissions(user, draft.definition, on)
  recordAutomationAudit(user.ownerUserId, 'automation.ai.draft-from-run', run.automationId, 'Ad-hoc AI automation', {
    runId
  })
  return draft
}

const saveWorkflowInput = z.strictObject({
  yaml: workflowYaml,
  inputRevision: workflowRevision.optional(),
  secretChanges: workflowSecretChanges.optional()
})

export const saveAutomationAction = async (workflowId: string | null, input: SaveAutomationInput) =>
  runSafeAction(
    async () => {
      const { id } = parseActionInput(optionalWorkflowTarget, { id: workflowId })
      const { yaml, ...bindings } = parseActionInput(saveWorkflowInput, input, {
        fieldMessages: { yaml: 'Enter workflow YAML of up to 250,000 characters.' }
      })
      const user = await requireAutomationUser('automations:manage')
      assertAssistantMay(user.scopes, 'saveWorkflows')
      const validation = await validatePermittedWorkflowYaml(user, yaml)
      if (!validation.valid || !validation.definition) {
        const message = validation.errors[0] ?? 'Automation YAML is invalid.'
        throw new PublicActionError(message, { code: 'validation', status: 400, fieldErrors: { yaml: [message] } })
      }
      const payload = { yaml: validation.yaml ?? yaml, ...bindings }
      const automation = id
        ? await orchestratorAutomationsClient.update(user.ownerUserId, id, payload)
        : await orchestratorAutomationsClient.create(user.ownerUserId, payload)
      revalidatePath(pagePath('/automations/workflows'))
      revalidatePath(pagePath('/automations/workflows/[id]', { id: automation.id }))
      recordAutomationAudit(
        user.ownerUserId,
        id ? 'automation.update' : 'automation.create',
        automation.id,
        automation.name,
        id ? { fields: bindings.secretChanges === undefined ? ['yaml'] : ['yaml', 'secretChanges'] } : undefined
      )
      return automation
    },
    { fallbackMessage: 'Could not save the workflow.', logLabel: 'saveAutomationAction failed' }
  )

export const deleteAutomationAction = async (workflowId: string) =>
  runSafeAction(
    async () => {
      const { id } = parseActionInput(workflowTarget, { id: workflowId })
      const user = await requireAutomationUser('automations:manage')
      assertAssistantMay(user.scopes, 'saveWorkflows')
      const automation = await orchestratorAutomationsClient.remove(user.ownerUserId, id)
      revalidatePath(pagePath('/automations/workflows'))
      recordAutomationAudit(user.ownerUserId, 'automation.delete', automation.id, automation.name)
      return automation
    },
    { fallbackMessage: 'Could not delete the workflow.', logLabel: 'deleteAutomationAction' }
  )

export const deleteAutomationsAction = async (workflowIds: string[]) => runBulk(workflowIds, deleteAutomationAction)
