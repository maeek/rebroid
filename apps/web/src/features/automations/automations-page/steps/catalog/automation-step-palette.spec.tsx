import { renderHook } from '@testing-library/react'
import { expect, it } from 'vitest'
import { withIntl } from '@/test/intl-provider'
import { WorkflowMachineTypeContext } from '../shared/workflow-machine-type'
import { useStepPaletteGroups } from './automation-step-palette'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import type { TargetCapability } from '@rebroid/core/automation/target-capabilities'

const command = (uses: string, needs: TargetCapability[] = [], on?: AutomationCommand['on']): AutomationCommand => ({
  uses,
  label: uses,
  description: '',
  requiredPermissions: [],
  administratorOnly: false,
  needs,
  on,
  inputSchema: {},
  outputs: [],
  editor: { inputDefaults: {}, inputFieldOrder: [], yamlSnippetFields: [] }
})

const Intl = withIntl('en')
const groups = (commands: AutomationCommand[], type: WorkflowMachineType | null) =>
  renderHook(() => useStepPaletteGroups(commands), {
    wrapper: ({ children }) => (
      <Intl>
        <WorkflowMachineTypeContext.Provider value={type}>{children}</WorkflowMachineTypeContext.Provider>
      </Intl>
    )
  }).result.current

it('groups the power steps, and leaves them out of a workflow for another type of machine', () => {
  const commands = [command('machine.forceOff', ['stop']), command('machine.start', ['start']), command('debug.log')]
  const power = (type: WorkflowMachineType | null) => groups(commands, type).find(({ group }) => group === 'Power')
  expect(power('virtual-machine')?.items.map(({ label }) => label)).toEqual(['Start machine', 'Force off machine'])
  expect(power(null)?.items).toHaveLength(2)
  expect(power('android')).toBeUndefined()
  expect(groups(commands, 'android').flatMap(({ items }) => items.map(({ choice }) => choice))).toContain('debug.log')
})

it('offers the snapshot steps to workflows for virtual machines only', () => {
  const commands = [command('machine.revertSnapshot', ['snapshots']), command('machine.createSnapshot', ['snapshots'])]
  const snapshots = (type: WorkflowMachineType) =>
    groups(commands, type)
      .find(({ group }) => group === 'Snapshots')
      ?.items.map(({ label }) => label)
  expect(snapshots('virtual-machine')).toEqual(['Take snapshot', 'Revert to snapshot'])
  expect(snapshots('docker')).toBeUndefined()
  expect(snapshots('android')).toBeUndefined()
})

it('offers mouse and keyboard to workflows for virtual machines, right after the gestures', () => {
  const commands = [
    command('keyboard.press', ['desktop-input']),
    command('mouse.click', ['pointer', 'desktop-input']),
    command('screen.tap', ['pointer']),
    command('ai.run', ['screen', 'ai'])
  ]
  const offered = (type: WorkflowMachineType) =>
    groups(commands, type)
      .filter(({ group }) => group !== 'Flow control')
      .map(({ group, items }) => [group, items.map(({ label }) => label)])
  expect(offered('virtual-machine')).toEqual([
    ['Touch & gestures', ['Tap relative position']],
    ['Mouse & keyboard', ['Click', 'Press keys']]
  ])
  expect(offered('android')).toEqual([
    ['Touch & gestures', ['Tap relative position']],
    ['AI', ['Run a device agent task']]
  ])
})

it('says that a tap is a click on a virtual machine', () => {
  const tap = (type: WorkflowMachineType) =>
    groups([command('screen.tap', ['pointer'], { 'virtual-machine': { description: 'Clicks.' } })], type)
      .flatMap(({ items }) => items)
      .find(({ choice }) => choice === 'screen.tap')?.description
  expect(tap('virtual-machine')).toBe('Clicks the left mouse button at a point of the screen, given from 0 to 1.')
  expect(tap('android')).toBe('Taps normalized screen coordinates from 0 to 1.')
})

it('says what a step does to a container, and falls back to the general text', () => {
  const commands = [
    command('machine.shutdown', [], { container: { description: 'Stops it.', losesData: true } }),
    command('debug.log')
  ]
  const descriptions = (type: WorkflowMachineType) =>
    groups(commands, type).flatMap(({ items }) =>
      items.filter(({ choice }) => choice.includes('.')).map(({ description }) => description)
    )
  const log = 'Records a message in the run step results.'
  expect(descriptions('docker')).toEqual([
    'Stops the container. The engine ends it by force when its stop time runs out. A container that is set to be removed when it is off is deleted.',
    log
  ])
  expect(descriptions('virtual-machine')).toEqual([
    'Asks the guest to shut down and does not wait until the machine is off.',
    log
  ])
})

it('shows the own text of a step that has no translation, never the general one', () => {
  const commands = [command('debug.log', [], { container: { description: 'Writes to the container.' } })]
  const [log] = groups(commands, 'docker')
    .flatMap(({ items }) => items)
    .filter(({ choice }) => choice === 'debug.log')
  expect(log.description).toBe('Writes to the container.')
})

it('says which steps a connected device cannot run, in workflows for Android', () => {
  const commands = [command('screen.tap', ['screen', 'pointer']), command('android.adbShell', ['shell'])]
  const marked = (type: WorkflowMachineType | null) =>
    groups(commands, type).flatMap(({ items }) =>
      items.filter(({ description }) => description.endsWith('Virtual devices only.')).map(({ choice }) => choice)
    )
  expect(marked('android')).toEqual(['android.adbShell'])
  expect(marked(null)).toEqual([])
})
