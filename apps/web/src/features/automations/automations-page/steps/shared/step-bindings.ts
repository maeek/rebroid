import { fieldReference, fieldText } from '@rebroid/core/automation/command-registry'
import { textPlaceholders, type Placeholder } from '@rebroid/core/automation/text-template'
import { workflowInputKey } from '../value-ref/workflow-input-key'
import type { AutomationFieldRef } from '@rebroid/core/automation/definition'

/** A value of a step that is known only while the workflow runs. */
export type StepBinding =
  | { kind: 'input'; key: string }
  | { kind: 'ref'; ref: AutomationFieldRef }
  | { kind: 'text'; placeholders: Placeholder[] }
  /** Looks like a binding, and is none that a run understands. */
  | { kind: 'broken'; written: '$input' | '$ref' | '$text' }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export const bindingOf = (value: unknown): StepBinding | null => {
  if (!isRecord(value)) return null
  if (Object.hasOwn(value, '$input')) {
    const key = workflowInputKey(value)
    return key && Object.keys(value).length === 1 ? { kind: 'input', key } : { kind: 'broken', written: '$input' }
  }
  if (Object.hasOwn(value, '$ref')) {
    const ref = fieldReference(value)
    return ref ? { kind: 'ref', ref } : { kind: 'broken', written: '$ref' }
  }
  const text = fieldText(value)
  if (text === undefined) return null
  return text === null ? { kind: 'broken', written: '$text' } : { kind: 'text', placeholders: textPlaceholders(text) }
}

/** Visits every binding in what a step takes, with the path of its field. */
export const visitBindings = (
  value: unknown,
  visit: (binding: StepBinding, path: string[]) => void,
  path: string[] = []
): void => {
  const binding = bindingOf(value)
  if (binding) visit(binding, path)
  else if (Array.isArray(value)) value.forEach((item, index) => visitBindings(item, visit, [...path, String(index)]))
  else if (isRecord(value)) for (const [key, item] of Object.entries(value)) visitBindings(item, visit, [...path, key])
}

const stepNames = /\{\{|\{steps\.([^{}.]+)\.([^{}]*)\}/g

/** Names the steps in a text by their new ids. */
export const renameInText = (text: string, ids: ReadonlyMap<string, string>) =>
  text.replace(stepNames, (source, id?: string, output?: string) => {
    const next = id === undefined ? undefined : ids.get(id)
    return next === undefined ? source : `{steps.${next}.${output}}`
  })

/** The same value with every step named by its new id. Returns the value itself when nothing changes. */
export const renameInValue = (value: unknown, ids: ReadonlyMap<string, string>): unknown => {
  if (Array.isArray(value)) {
    const next = value.map(item => renameInValue(item, ids))
    return next.some((item, index) => item !== value[index]) ? next : value
  }
  if (!isRecord(value)) return value
  const ref = fieldReference(value)
  if (ref) {
    const stepId = ref.source === 'stepOutput' ? ids.get(ref.stepId) : undefined
    return stepId === undefined ? value : { $ref: { ...ref, stepId } }
  }
  const text = fieldText(value)
  if (typeof text === 'string') {
    const next = renameInText(text, ids)
    return next === text ? value : { $text: next }
  }
  const entries = Object.entries(value).map(([key, item]) => [key, renameInValue(item, ids)] as const)
  return entries.some(([key, item]) => item !== value[key]) ? Object.fromEntries(entries) : value
}
