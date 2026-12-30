import { screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { renderWithLocale } from '@/test/i18n'
import { defaultConditionStep, defaultStep } from './builder-utils'
import { permittedCommandsFor, refusedStepsFor } from './refused-steps'
import { RefusedStepsNotice } from './refused-steps-notice'
import type { AutomationCommand } from '@/shared/contracts/automation'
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

it('leaves out of the library what the account may use on another type only', () => {
  const commands = [{ uses: 'screen.tap' }, { uses: 'debug.log' }] as AutomationCommand[]
  expect(usesOf(permittedCommandsFor('android', commands, refused))).toEqual(['debug.log'])
  expect(usesOf(permittedCommandsFor('virtual-machine', commands, refused))).toEqual(['screen.tap', 'debug.log'])
})

it('says which permission each step lacks', () => {
  renderWithLocale(<RefusedStepsNotice steps={refused.slice(0, 1)} />, 'en')
  expect(screen.getByText('Your account may not run these steps')).toBeVisible()
  expect(screen.getByText('Delete Android file – Android devices: Change and delete files')).toBeVisible()
})
