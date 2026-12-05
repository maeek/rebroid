import type { RunnableAutomationOption } from '@/shared/contracts/automation'
import type { WorkflowShortcutInput } from '@/shared/contracts/workflow-shortcut'

export function shortcutInputsFromRun(
  workflow: RunnableAutomationOption,
  values: Record<string, string>
): WorkflowShortcutInput['inputSettings'] {
  if (!workflow.inputs?.length) return undefined
  const textValues: Record<string, string> = {}
  let askBeforeRun = false
  for (const input of workflow.inputs) {
    if (!Object.hasOwn(values, input.key)) continue
    if (input.type === 'text') textValues[input.key] = values[input.key]
    else askBeforeRun = true
  }
  return { revision: workflow.inputRevision ?? 0, textValues, askBeforeRun }
}

export function missingShortcutInputs(workflow: RunnableAutomationOption, values: Record<string, string>) {
  return (
    workflow.inputs?.filter(
      input =>
        input.required && !values[input.key] && !input.default && !workflow.configuredSecrets?.includes(input.key)
    ) ?? []
  )
}
