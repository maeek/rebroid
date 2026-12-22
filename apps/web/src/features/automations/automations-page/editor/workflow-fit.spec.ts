import { expect, it } from 'vitest'
import { shownTargetKinds, workflowFit } from './workflow-fit'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type { AutomationDefinition } from '@rebroid/core/automation/definition'

const commands = [
  { uses: 'machine.start', needs: ['start'] },
  { uses: 'android.tap', needs: ['android'] },
  { uses: 'debug.log', needs: [] }
] as unknown as AutomationCommand[]

const workflow = (...uses: string[]) =>
  ({ spec: { steps: uses.map(name => ({ id: name, uses: name, with: {} })) } }) as unknown as AutomationDefinition

it('works out the kinds from the steps, and names the steps when none fits', () => {
  expect(workflowFit(workflow('debug.log'), commands)?.runsOn).toEqual(['device', 'virtual-machine'])
  expect(workflowFit(workflow('machine.start'), commands)).toEqual({ runsOn: ['virtual-machine'], conflict: null })
  expect(workflowFit(workflow('machine.start', 'android.tap'), commands)).toMatchObject({
    runsOn: [],
    conflict: { device: { uses: 'machine.start' }, 'virtual-machine': { uses: 'android.tap' } }
  })
})

it('says nothing about a draft it cannot read or a command the account does not have', () => {
  expect(workflowFit(null, commands)).toBeNull()
  expect(workflowFit(workflow('machine.forceOff'), commands)).toBeNull()
})

it('names only kinds that are on, unless the workflow fits nothing else', () => {
  expect(shownTargetKinds(['device', 'virtual-machine'], ['device'])).toEqual(['device'])
  expect(shownTargetKinds(['virtual-machine'], ['device'])).toEqual(['virtual-machine'])
})
