import { AUTOMATION_DRAFT_TIMEOUT_MS } from '@rebroid/core/automation/yaml-draft'
import { aiPromptSuggestionsSchema, clearedAdHocAiRunsSchema } from '@rebroid/core/contracts/automation-ai'
import {
  activeAutomationRunSchema,
  adHocAiRunHistorySchema,
  automationRunEventPageSchema,
  automationRunEventSchema,
  automationRunPictureSchema,
  automationRunHistoryRowSchema,
  automationRunSchema,
  busyMachineSchema,
  workflowRunHistoryPageSchema,
  type BusyMachinesQuery,
  type WorkflowRunHistoryQuery as HistoryQuery
} from '@rebroid/core/contracts/automation-runs'
import { automationTriggerSchema, automationTriggersGridPageSchema } from '@rebroid/core/contracts/automation-triggers'
import {
  automationCommandSchema,
  automationOptionSchema,
  automationSchema,
  automationsGridPageSchema,
  automationValidationSchema,
  runnableAutomationOptionSchema
} from '@rebroid/core/contracts/automations'
import { z } from 'zod'
import { encodePathSegment } from '../path-segment'
import { emptyRequest, jsonRequest, requestVoid, responseRequest } from '../request'
import { withoutStepImages } from './run-step-images'
import type {
  AutomationsGridQuery,
  AutomationTriggersGridQuery,
  DraftAutomationYamlInput,
  RunAdHocAiAutomationInput,
  RunAutomationInput,
  RunAutomationStepsInput,
  RunOnMachineInput,
  SaveAutomationInput,
  SaveAutomationTriggerInput,
  SuggestAdHocAiPromptsInput,
  UpdateAutomationTriggerInput,
  WorkflowRunHistoryQuery
} from '@/shared/contracts/automation'

const ownerQuery = (ownerUserId: string, filters: AutomationsGridQuery | AutomationTriggersGridQuery = {}) => {
  const query = new URLSearchParams({ ownerUserId })
  for (const [key, value] of Object.entries(filters)) {
    const text = String(value ?? '').trim()
    if (text && key !== 'ownerUserId') query.set(key, text)
  }
  return query.toString()
}

export const orchestratorAutomationsClient = {
  listCommands() {
    return emptyRequest('/automations/commands', z.array(automationCommandSchema))
  },

  validateYaml(yaml: string) {
    return jsonRequest('/automations/validate-yaml', 'POST', { yaml }, automationValidationSchema)
  },

  draftYamlStream(input: DraftAutomationYamlInput, signal?: AbortSignal) {
    return responseRequest('/automations/draft-yaml/stream', {
      method: 'POST',
      body: JSON.stringify(input),
      timeoutMs: AUTOMATION_DRAFT_TIMEOUT_MS + 15_000,
      signal
    })
  },

  listOptions(ownerUserId: string) {
    return emptyRequest(`/automations/options?${ownerQuery(ownerUserId)}`, z.array(automationOptionSchema))
  },

  listGrid(ownerUserId: string, input: AutomationsGridQuery = {}) {
    return emptyRequest(`/automations/grid?${ownerQuery(ownerUserId, input)}`, automationsGridPageSchema)
  },

  listRunnableOptions(ownerUserId: string) {
    return emptyRequest(
      `/automations/runnable/options?${ownerQuery(ownerUserId)}`,
      z.array(runnableAutomationOptionSchema)
    )
  },

  get(ownerUserId: string, id: string) {
    return emptyRequest(`/automations/${encodePathSegment(id)}?${ownerQuery(ownerUserId)}`, automationSchema)
  },

  create(ownerUserId: string, input: SaveAutomationInput) {
    return jsonRequest('/automations', 'POST', { ...input, ownerUserId }, automationSchema)
  },

  update(ownerUserId: string, id: string, input: Partial<SaveAutomationInput>) {
    return jsonRequest(
      `/automations/${encodePathSegment(id)}?${ownerQuery(ownerUserId)}`,
      'PATCH',
      input,
      automationSchema
    )
  },

  remove(ownerUserId: string, id: string) {
    return emptyRequest(`/automations/${encodePathSegment(id)}?${ownerQuery(ownerUserId)}`, automationSchema, {
      method: 'DELETE'
    })
  },

  run(ownerUserId: string, id: string, input: (RunAutomationInput | RunOnMachineInput) & { draftYaml?: string }) {
    return jsonRequest(
      `/automations/${encodePathSegment(id)}/runs`,
      'POST',
      { ...input, ownerUserId },
      automationRunSchema
    )
  },

  listRunHistory(ownerUserId: string, id: string, limit = 50) {
    const query = new URLSearchParams({ ownerUserId, limit: String(limit) })
    return emptyRequest(
      `/automations/${encodePathSegment(id)}/run-history?${query}`,
      z.array(automationRunHistoryRowSchema)
    )
  },

  searchRunHistory(
    ownerUserId: string,
    id: string | undefined,
    input: WorkflowRunHistoryQuery,
    matching: Pick<HistoryQuery, 'matchingTargetIds' | 'matchingVirtualMachines'>
  ) {
    const path =
      id === undefined ? '/automations/runs/history/search' : `/automations/${encodePathSegment(id)}/run-history/search`
    return jsonRequest(path, 'POST', { ...input, ...matching, ownerUserId }, workflowRunHistoryPageSchema)
  },

  assertShortcutViewerTarget(ownerUserId: string, runId: string, targetDeviceId: string) {
    const path = `/automations/runs/${encodePathSegment(runId)}/managed-viewer-target`
    return requestVoid(`${path}/${encodePathSegment(targetDeviceId)}?${ownerQuery(ownerUserId)}`)
  },

  async getRun(ownerUserId: string, runId: string, signal?: AbortSignal) {
    const run = await emptyRequest(
      `/automations/runs/${encodePathSegment(runId)}?${ownerQuery(ownerUserId)}`,
      automationRunSchema,
      { signal }
    )
    return withoutStepImages(run)
  },

  /**
   * The newest picture that a step of the run took, small enough for an AI model. `maxSide` makes the longer side
   * shorter still, such as 960 for the screen of a phone.
   */
  async getRunPicture(ownerUserId: string, runId: string, signal?: AbortSignal, maxSide?: number) {
    const query = new URLSearchParams({ ownerUserId, ...(maxSide !== undefined && { maxSide: String(maxSide) }) })
    const path = `/automations/runs/${encodePathSegment(runId)}/picture?${query}`
    return (await emptyRequest(path, automationRunPictureSchema, { signal })).picture
  },

  cancelRun(ownerUserId: string, runId: string) {
    return jsonRequest(
      `/automations/runs/${encodePathSegment(runId)}/cancel?${ownerQuery(ownerUserId)}`,
      'POST',
      {},
      automationRunSchema
    )
  },

  listRunConversationEvents(ownerUserId: string, runId: string) {
    return emptyRequest(
      `/automations/runs/${encodePathSegment(runId)}/events/conversation?${ownerQuery(ownerUserId)}`,
      z.array(automationRunEventSchema)
    )
  },

  listRunEventPage(ownerUserId: string, runId: string, after: number, signal: AbortSignal) {
    const query = new URLSearchParams({ ownerUserId, after: String(after) })
    return emptyRequest(
      `/automations/runs/${encodePathSegment(runId)}/events/page?${query}`,
      automationRunEventPageSchema,
      { signal }
    )
  },

  runAdHocAi(ownerUserId: string, input: RunAdHocAiAutomationInput) {
    return jsonRequest('/automations/ai/runs', 'POST', { ...input, ownerUserId }, automationRunSchema)
  },

  runSteps(ownerUserId: string, input: RunAutomationStepsInput) {
    return jsonRequest('/automations/steps/runs', 'POST', { ...input, ownerUserId }, automationRunSchema)
  },

  suggestAdHocAiPrompts(ownerUserId: string, input: SuggestAdHocAiPromptsInput) {
    return jsonRequest('/automations/ai/suggestions', 'POST', { ...input, ownerUserId }, aiPromptSuggestionsSchema)
  },

  listAdHocAiRunHistory(ownerUserId: string, targetDeviceId: string, limit: number, attachmentId?: string) {
    const query = new URLSearchParams({ ownerUserId, targetDeviceId, limit: String(limit) })
    if (attachmentId) query.set('attachmentId', attachmentId)
    return emptyRequest(`/automations/ai/run-history?${query}`, z.array(adHocAiRunHistorySchema))
  },

  clearAdHocAiRuns(ownerUserId: string, targetDeviceId: string, attachmentId?: string) {
    const query = new URLSearchParams({ ownerUserId, targetDeviceId })
    if (attachmentId) query.set('attachmentId', attachmentId)
    return emptyRequest(`/automations/ai/runs?${query.toString()}`, clearedAdHocAiRunsSchema, { method: 'DELETE' })
  },

  listActiveRuns(ownerUserId: string) {
    return emptyRequest(`/automations/runs/active?${ownerQuery(ownerUserId)}`, z.array(activeAutomationRunSchema))
  },

  /** The machines in a run, those of every account for an administrator. */
  listBusyMachines(ownerUserId: string, scope: BusyMachinesQuery['scope']) {
    return emptyRequest(
      `/automations/runs/busy-machines?${new URLSearchParams({ ownerUserId, scope }).toString()}`,
      z.array(busyMachineSchema)
    )
  },

  listTriggers(ownerUserId: string) {
    return emptyRequest(`/automations/triggers?${ownerQuery(ownerUserId)}`, z.array(automationTriggerSchema))
  },

  listTriggersGrid(ownerUserId: string, input: AutomationTriggersGridQuery = {}) {
    return emptyRequest(
      `/automations/triggers/grid?${ownerQuery(ownerUserId, input)}`,
      automationTriggersGridPageSchema
    )
  },

  getTrigger(ownerUserId: string, id: string) {
    return emptyRequest(
      `/automations/triggers/${encodePathSegment(id)}?${ownerQuery(ownerUserId)}`,
      automationTriggerSchema
    )
  },

  createTrigger(ownerUserId: string, input: SaveAutomationTriggerInput) {
    return jsonRequest('/automations/triggers', 'POST', { ...input, ownerUserId }, automationTriggerSchema)
  },

  updateTrigger(ownerUserId: string, id: string, input: UpdateAutomationTriggerInput) {
    return jsonRequest(
      `/automations/triggers/${encodePathSegment(id)}?${ownerQuery(ownerUserId)}`,
      'PATCH',
      input,
      automationTriggerSchema
    )
  },

  removeTrigger(ownerUserId: string, id: string) {
    return emptyRequest(
      `/automations/triggers/${encodePathSegment(id)}?${ownerQuery(ownerUserId)}`,
      automationTriggerSchema,
      { method: 'DELETE' }
    )
  },

  runTrigger(ownerUserId: string, id: string) {
    return jsonRequest(
      `/automations/triggers/${encodePathSegment(id)}/runs`,
      'POST',
      { ownerUserId },
      automationRunSchema
    )
  }
}
