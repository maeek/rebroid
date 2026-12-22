import { visitAutomationSteps, type AutomationDefinition } from '@rebroid/core/automation/definition'
import {
  kindsThatRun,
  targetConflict,
  type TargetCapability,
  type UnsupportedStep,
  type WorkflowTargetKind
} from '@rebroid/core/automation/target-capabilities'
import type { AutomationCommand } from '@/shared/contracts/automation'

export type WorkflowFit = {
  /** The kinds of machine that can run every step. */
  runsOn: WorkflowTargetKind[]
  /** When there is none, the first step each kind cannot run. */
  conflict: Record<WorkflowTargetKind, UnsupportedStep> | null
}

/** What a workflow can run on as edited. Null while a step uses a command this account does not know. */
export const workflowFit = (
  definition: AutomationDefinition | null,
  commands: readonly AutomationCommand[]
): WorkflowFit | null => {
  if (!definition) return null
  const needs = new Map(commands.map(command => [command.uses, command.needs as TargetCapability[]]))
  let known = true
  visitAutomationSteps(definition.spec.steps, step => {
    if ('uses' in step && !needs.has(step.uses)) known = false
  })
  if (!known) return null
  const needsOf = (uses: string) => needs.get(uses) ?? []
  return { runsOn: kindsThatRun(definition, needsOf), conflict: targetConflict(definition, needsOf) }
}

/** The kinds to name in the header: those that are on, unless the workflow only fits one that is off. */
export const shownTargetKinds = (runsOn: readonly WorkflowTargetKind[], enabled: readonly WorkflowTargetKind[]) => {
  const shown = runsOn.filter(kind => enabled.includes(kind))
  return shown.length ? shown : runsOn
}
