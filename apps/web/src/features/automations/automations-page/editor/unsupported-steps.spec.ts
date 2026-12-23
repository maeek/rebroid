import { expect, it } from 'vitest'
import { defaultConditionStep, defaultStep } from './builder-utils'
import { unsupportedStepsFor } from './unsupported-steps'
import type { AutomationCommand } from '@/shared/contracts/automation'

const commands = [
  { uses: 'machine.start', needs: ['start'] },
  { uses: 'android.tap', needs: ['android'] },
  { uses: 'debug.log', needs: [] },
  { uses: 'machine.waitForState', needs: ['state'] },
  { uses: 'container.exec', needs: ['exec'] }
] as unknown as AutomationCommand[]

it('names each step that does not work on the type once, in branches too', () => {
  const steps = [
    defaultStep('debug.log'),
    defaultStep('machine.start'),
    { ...defaultConditionStep(), thenSteps: [defaultStep('machine.start')], elseSteps: [defaultStep('android.tap')] },
    { ...defaultStep('android.tap'), outcomes: { onFailure: { steps: [defaultStep('machine.start')] } } }
  ]
  expect(unsupportedStepsFor('android', steps, commands)).toEqual([{ uses: 'machine.start' }])
  expect(unsupportedStepsFor('virtual-machine', steps, commands)).toEqual([{ uses: 'android.tap' }])
  expect(unsupportedStepsFor('virtual-machine', [defaultStep('debug.log')], commands)).toEqual([])
})

it('names a step whose own settings are not valid yet, and none that the account does not have', () => {
  expect(unsupportedStepsFor('android', [{ ...defaultStep('machine.start'), withJson: '{' }], commands)).toEqual([
    { uses: 'machine.start' }
  ])
  expect(unsupportedStepsFor('android', [defaultStep('machine.forceOff')], commands)).toEqual([])
})

it('names a wait for a state that the type never reaches, and a command where none can run', () => {
  const awaiting = (state: string) => ({ ...defaultStep('machine.waitForState'), withJson: JSON.stringify({ state }) })
  const steps = [awaiting('healthy'), defaultStep('container.exec')]
  expect(unsupportedStepsFor('docker', steps, commands)).toEqual([])
  expect(unsupportedStepsFor('virtual-machine', steps, commands)).toEqual([
    { uses: 'machine.waitForState', state: 'healthy' },
    { uses: 'container.exec' }
  ])
  expect(
    unsupportedStepsFor('docker', [awaiting('guest-agent'), awaiting('running'), awaiting('guest-agent')], commands)
  ).toEqual([{ uses: 'machine.waitForState', state: 'guest-agent' }])
})
