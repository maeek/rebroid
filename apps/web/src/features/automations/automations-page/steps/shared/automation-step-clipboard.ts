import { currentStepName } from '@rebroid/core/automation/definition-upgrade'
import { z } from 'zod'
import { automationStepFormSchema } from '../../editor/step-form'
import { mapAutomationSteps } from '../tree/automation-step-tree'
import { nestedListsForStep } from '../tree/step-branches'
import { rewriteAutomationStepReferences } from './automation-step-reference-rewrite'
import type { AutomationStepForm } from '../../editor/step-form'

const stepClipboardPayloadType = 'rebroid.workflow.step'

const stepClipboardPayloadSchema = z.object({
  type: z.literal(stepClipboardPayloadType),
  version: z.literal(1),
  step: automationStepFormSchema
})

export const copyAutomationStepToClipboard = async (step: AutomationStepForm) => {
  await navigator.clipboard.writeText(
    JSON.stringify({
      type: stepClipboardPayloadType,
      version: 1,
      step
    } satisfies z.input<typeof stepClipboardPayloadSchema>)
  )
}

export const readAutomationStepFromClipboard = async (existingSteps: AutomationStepForm[]) => {
  const text = await navigator.clipboard.readText()
  return readAutomationStepFromText(text, existingSteps)
}

export const readAutomationStepFromText = (text: string, existingSteps: AutomationStepForm[]) => {
  const parsed = parseClipboardPayload(text)
  return parsed ? cloneAutomationStep(parsed, existingSteps) : null
}

export const cloneAutomationStep = (step: AutomationStepForm, existingSteps: AutomationStepForm[]) => {
  const usedIds = collectAutomationStepIds(existingSteps)
  const ids = new Map<string, string>()
  const steps = mapAutomationSteps([step], item => {
    const id = item.id.trim()
    const nextId = id ? uniqueStepId(`${id}-copy`, usedIds) : id
    if (id) ids.set(id, nextId)
    const clone = { ...item, id: nextId, clientKey: createClientKey() }
    return clone.kind === 'switch'
      ? { ...clone, cases: clone.cases.map(entry => ({ ...entry, clientKey: createClientKey() })) }
      : clone
  })
  return rewriteAutomationStepReferences(steps, ids)[0]
}

export const isAutomationStepForm = (value: unknown): value is AutomationStepForm =>
  automationStepFormSchema.safeParse(value).success

const collectAutomationStepIds = (steps: AutomationStepForm[]) => {
  const ids = new Set<string>()
  const visit = (step: AutomationStepForm) => {
    if (step.id.trim()) ids.add(step.id.trim())
    nestedListsForStep(step).forEach(branch => branch.steps.forEach(visit))
  }
  steps.forEach(visit)
  return ids
}

const uniqueStepId = (id: string, usedIds: Set<string>) => {
  if (!id || !usedIds.has(id)) {
    if (id) usedIds.add(id)
    return id
  }

  const base = id.replace(/-copy(?:-\d+)?$/, '')
  let index = 1
  let candidate = `${base}-copy`
  while (usedIds.has(candidate)) {
    index += 1
    candidate = `${base}-copy-${index}`
  }
  usedIds.add(candidate)
  return candidate
}

const parseClipboardPayload = (text: string) => {
  try {
    const payload = stepClipboardPayloadSchema.safeParse(JSON.parse(text))
    return payload.success ? mapAutomationSteps([payload.data.step], withCurrentNames)[0] : null
  } catch {
    return null
  }
}

/** The step may come from an older Rebroid, which knew some steps by another name. */
const withCurrentNames = (step: AutomationStepForm): AutomationStepForm =>
  step.kind === 'action'
    ? {
        ...step,
        uses: currentStepName(step.uses),
        withJson: step.uses === 'ai.run' ? withCurrentCapabilities(step.withJson) : step.withJson
      }
    : step

/** The task of a device agent lists the steps it may use by name. */
const withCurrentCapabilities = (withJson: string) => {
  let input: unknown
  try {
    input = JSON.parse(withJson)
  } catch {
    return withJson
  }
  if (!isRecord(input) || !Array.isArray(input.capabilities)) return withJson
  const names: unknown[] = input.capabilities.map((uses: unknown) =>
    typeof uses === 'string' ? currentStepName(uses) : uses
  )
  return JSON.stringify({ ...input, capabilities: [...new Set(names)] }, null, 2)
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

const createClientKey = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`
