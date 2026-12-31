import { expect, it } from 'vitest'
import { defaultConditionStep, defaultStep } from './builder-utils'
import { refusedStepsFor } from './refused-steps'
import type { RefusedStep } from '@/shared/model/workflows/refused-step'

const refused: RefusedStep[] = [
  { uses: 'android.deleteFile', kind: 'device', missing: ['applications:manage-files'] },
  { uses: 'screen.tap', kind: 'device', missing: ['applications:control-viewer'] },
  { uses: 'machine.start', kind: 'virtual-machine', missing: ['virtual-machines:start'] }
]
const usesOf = (steps: { uses: string }[]) => steps.map(({ uses }) => uses)

it('names the refused steps of a workflow on its type, in branches and among the tools of the agent', () => {
  const steps = [
    defaultStep('debug.log'),
    { ...defaultConditionStep(), thenSteps: [defaultStep('android.deleteFile'), defaultStep('android.deleteFile')] },
    { ...defaultStep('ai.run'), withJson: JSON.stringify({ capabilities: ['screen.tap'] }) }
  ]
  expect(usesOf(refusedStepsFor('android', steps, refused))).toEqual(['android.deleteFile', 'screen.tap'])
  expect(refusedStepsFor('virtual-machine', steps, refused)).toEqual([])
})
