import { actionInputBinding, fieldText } from '@rebroid/core/automation/command-registry'
import { cutText } from '@rebroid/core/text/cut-text'
import { getAutomationActionDefinition } from '../../actions/action-registry'
import { parseStepInput } from '../shared/automation-step-utils'
import { workflowInputKey } from '../value-ref/workflow-input-key'
import type { AutomationStepForm } from '../../editor/step-form'

export type StepDetailRow = { label: string; value: string }

/** How setting values read on a card, in the active language. */
export type StepDetailText = {
  on: string
  off: string
  input: (name: string) => string
  /** The name of a known setting, such as `timeoutMs`. Another one reads as its key. */
  setting: (key: string) => string | undefined
  /** A whole or one-decimal number of seconds, such as "10 s" or "0.3 s". */
  seconds: (seconds: number) => string
}

const englishDetailText: StepDetailText = {
  on: 'on',
  off: 'off',
  input: name => `input ${name}`,
  setting: () => undefined,
  seconds: value => `${value} s`
}

const humanize = (key: string) => {
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_.-]+/g, ' ')
    .trim()
    .toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

const shorten = (text: string, max = 32) => (text.length > max ? `${cutText(text, max - 1)}…` : text)

const seconds = (ms: number) => Number((ms / 1000).toFixed(ms % 1000 === 0 ? 0 : 1))

/** A setting as a short phrase, or null for empty values and for objects and lists, which read badly on a card. */
const formatValue = (text: StepDetailText, key: string, setting: unknown): string | null => {
  const value = fieldText(setting) ?? setting
  if (value === null || value === undefined || value === '') return null
  const input = workflowInputKey(value)
  if (input) return text.input(input)
  const binding = actionInputBinding(value)
  if (binding) return `${binding.stepId} → ${binding.outputKey}`
  if (typeof value === 'boolean') return value ? text.on : text.off
  if (typeof value === 'number') return /Ms$/.test(key) ? text.seconds(seconds(value)) : String(value)
  if (typeof value === 'string') return shorten(value)
  return null
}

/**
 * Up to two of an action's simple settings, for the line under its summary on the canvas. Settings the summary
 * already mentions are left out.
 */
export const stepDetailRows = (
  step: AutomationStepForm,
  summary = '',
  limit = 2,
  text: StepDetailText = englishDetailText
): StepDetailRow[] => {
  if (step.kind !== 'action') return []
  const input = parseStepInput(step)
  const isBound = Object.values(input).some(value => workflowInputKey(value) || actionInputBinding(value))
  if (summary && !isBound && getAutomationActionDefinition(step.uses).summaryIsComplete) return []
  const said = summary.toLowerCase()
  const rows: StepDetailRow[] = []
  for (const [key, value] of Object.entries(input)) {
    const formatted = formatValue(text, key, value)
    if (!formatted || said.includes(formatted.toLowerCase())) continue
    rows.push({ label: text.setting(key) ?? humanize(key.replace(/Ms$/, '')), value: formatted })
    if (rows.length === limit) break
  }
  return rows
}
