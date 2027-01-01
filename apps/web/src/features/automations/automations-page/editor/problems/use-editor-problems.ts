import { useCallback, useMemo, useState } from 'react'
import { useValueChange } from '@/hooks/use-value-change'
import { blockingProblems, type WorkflowProblem } from './workflow-problems'
import type { FieldFocus } from '../../steps/shared/workflow-problems-context'

/** The list of what is left to do: whether it is open, what a pick leads to, and how it reacts to Save. */
export const useEditorProblems = (
  problems: readonly WorkflowProblem[],
  {
    isPhone,
    startsOpen,
    select
  }: {
    isPhone: boolean
    /** A common job shows what it asks for as soon as it is there. */
    startsOpen: boolean
    select: (stepKey: string) => void
  }
) => {
  const [open, setOpen] = useState(startsOpen)
  const [tried, setTried] = useState(false)
  const [focus, setFocus] = useState<FieldFocus | null>(null)
  const blocking = useMemo(() => blockingProblems(problems), [problems])
  const byStep = useMemo(() => {
    const steps = new Map<string, WorkflowProblem[]>()
    for (const problem of problems) {
      if (problem.stepKey === null) continue
      steps.set(problem.stepKey, [...(steps.get(problem.stepKey) ?? []), problem])
    }
    return steps
  }, [problems])
  // Once all is well, a new empty field is only something to fill in again.
  useValueChange([blocking.length === 0], () => {
    if (blocking.length === 0) setTried(false)
  })
  const pick = useCallback(
    ({ stepKey, field }: Pick<WorkflowProblem, 'stepKey' | 'field'>) => {
      setOpen(false)
      if (stepKey === null) return
      select(stepKey)
      setFocus({ stepKey, field })
    },
    [select]
  )
  const context = useMemo(() => ({ problems, byStep, tried, focus, pick }), [byStep, focus, pick, problems, tried])
  return {
    context,
    blocking,
    open,
    setOpen,
    /** Marks what keeps the workflow from being saved and leads to the first of it. */
    showBlocking: () => {
      setTried(true)
      const first = blocking.find(({ stepKey }) => stepKey !== null)
      if (isPhone || !first) setOpen(true)
      else pick(first)
    }
  }
}
