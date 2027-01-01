import { createContext, useContext } from 'react'
import type { WorkflowProblem } from '../../editor/problems/workflow-problems'

/** A field that somebody picked from the list. Each pick is a new object, so picking it again focuses it again. */
export type FieldFocus = { stepKey: string; field?: string }

type ProblemsState = {
  problems: readonly WorkflowProblem[]
  /** What is left to do at each step, by its client key. */
  byStep: ReadonlyMap<string, readonly WorkflowProblem[]>
  /** Whether somebody tried to save. Until then a missing value is only a value to fill in, and nobody's mistake. */
  tried: boolean
  focus: FieldFocus | null
  /** Selects the step of a problem and focuses its field. */
  pick: (problem: Pick<WorkflowProblem, 'stepKey' | 'field'>) => void
  /** Saves the workflow and asks when it runs, which is the last question of a common job. */
  askWhen?: () => void
}

export const WorkflowProblemsContext = createContext<ProblemsState>({
  problems: [],
  byStep: new Map(),
  tried: false,
  focus: null,
  pick: () => undefined
})

const none: readonly WorkflowProblem[] = []

/** What is left to do at a step. */
export const useStepProblems = (clientKey: string) => {
  const { byStep, tried } = useContext(WorkflowProblemsContext)
  return { problems: byStep.get(clientKey) ?? none, tried }
}

/** A value to fill in is a warning only after somebody tried to save. Anything else is wrong at once. */
export const isWarning = ({ kind }: WorkflowProblem, tried: boolean) =>
  tried || (kind !== 'missing' && kind !== 'undecided')
