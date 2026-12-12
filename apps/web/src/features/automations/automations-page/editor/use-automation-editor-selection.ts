import { useState } from 'react'
import { useValueChange } from '@/hooks/use-value-change'
import { collectStepKeys, firstStepKey, WORKFLOW_START_KEY } from '../steps/shared/automation-step-selection'
import type { AutomationStepForm } from './builder-utils'

export const useAutomationEditorSelection = (initialSteps: AutomationStepForm[]) => {
  const [selectedStepKey, setSelectedStepKey] = useState<string | null>(() => firstStepKey(initialSteps))
  const [yamlStepKey, setYamlStepKey] = useState<string | null>(null)

  const pruneSelectionForSteps = (steps: AutomationStepForm[]) => {
    const currentStepKeySet = new Set([...collectStepKeys(steps), WORKFLOW_START_KEY])
    setSelectedStepKey(current => (current && currentStepKeySet.has(current) ? current : firstStepKey(steps)))
    setYamlStepKey(current => (current && currentStepKeySet.has(current) ? current : null))
  }

  const resetSelectionForSteps = (steps: AutomationStepForm[]) => {
    setSelectedStepKey(firstStepKey(steps))
    setYamlStepKey(null)
  }

  useValueChange([initialSteps], () => pruneSelectionForSteps(initialSteps))

  return { resetSelectionForSteps, selectedStepKey, setSelectedStepKey, setYamlStepKey, yamlStepKey }
}
