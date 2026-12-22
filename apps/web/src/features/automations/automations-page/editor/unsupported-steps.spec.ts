import { expect, it } from 'vitest'
import { unsupportedStepsFor } from './unsupported-steps'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type { AutomationDefinition } from '@rebroid/core/automation/definition'

const commands = [
  { uses: 'machine.start', needs: ['start'] },
  { uses: 'android.tap', needs: ['android'] },
  { uses: 'debug.log', needs: [] }
] as unknown as AutomationCommand[]

const step = (uses: string) => ({ id: uses, uses, with: {} })
const workflow = (...steps: object[]) => ({ spec: { steps } }) as unknown as AutomationDefinition

it('names each step that does not work on the type once, in branches too', () => {
  const mixed = workflow(step('debug.log'), step('machine.start'), {
    ...step('android.tap'),
    onFailure: { steps: [step('android.tap'), step('machine.start')] }
  })
  expect(unsupportedStepsFor('android', mixed, commands)).toEqual(['machine.start'])
  expect(unsupportedStepsFor('virtual-machine', mixed, commands)).toEqual(['android.tap'])
  expect(unsupportedStepsFor('virtual-machine', workflow(step('debug.log')), commands)).toEqual([])
})

it('says nothing about a draft it cannot read or a command the account does not have', () => {
  expect(unsupportedStepsFor('android', null, commands)).toEqual([])
  expect(unsupportedStepsFor('android', workflow(step('machine.forceOff')), commands)).toEqual([])
})
