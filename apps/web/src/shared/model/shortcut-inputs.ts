import type { RunnableAutomationOption } from '@/shared/contracts/automation'
import type { WorkflowShortcutInput } from '@/shared/contracts/workflow-shortcut'

export function shortcutInputsFromRun(
  workflow: RunnableAutomationOption,
  values: Record<string, string>
): WorkflowShortcutInput['inputSettings'] {
  const { inputs = [], resourceInputs = [] } = workflow
  if (inputs.length + resourceInputs.length === 0) return undefined
  const textValues: Record<string, string> = {}
  let askBeforeRun = false
  for (const { key } of resourceInputs) if (values[key]) textValues[key] = values[key]
  for (const input of inputs) {
    if (!Object.hasOwn(values, input.key)) continue
    if (input.type === 'text') textValues[input.key] = values[input.key]
    else askBeforeRun = true
  }
  return { revision: workflow.inputRevision ?? 0, textValues, askBeforeRun }
}

/** The inputs that a run needs and the shortcut has no value for. */
export const missingShortcutInputs = (
  { inputs = [], resourceInputs = [], configuredSecrets }: RunnableAutomationOption,
  values: Record<string, string>
): { key: string }[] => [
  ...resourceInputs.filter(({ key, required }) => required && !values[key]),
  ...inputs.filter(
    input => input.required && !values[input.key] && !input.default && !configuredSecrets?.includes(input.key)
  )
]
