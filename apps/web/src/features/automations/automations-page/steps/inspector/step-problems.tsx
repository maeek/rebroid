'use client'

import { IconAlertTriangle } from '@tabler/icons-react'
import { isWarning, useStepProblems } from '../shared/workflow-problems-context'

/** What is wrong with the step. A value to fill in joins it only after somebody tried to save. */
export function StepProblems({ stepKey }: { stepKey: string }) {
  const { problems, tried } = useStepProblems(stepKey)
  const shown = problems.filter(problem => isWarning(problem, tried))
  if (shown.length === 0) return null
  return (
    <ul
      role='status'
      className='grid gap-2 text-sm'
    >
      {shown.map(({ kind, field, text }, index) => (
        <li
          key={`${kind}:${field}:${index}`}
          className='grid grid-cols-[1rem_minmax(0,1fr)] gap-2.5'
        >
          <IconAlertTriangle
            aria-hidden
            className='mt-0.5 size-4 text-warning'
          />
          <span className='text-pretty [overflow-wrap:anywhere]'>{text}</span>
        </li>
      ))}
    </ul>
  )
}
