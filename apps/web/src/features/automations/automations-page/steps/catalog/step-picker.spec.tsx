/* eslint-disable testing-library/no-node-access -- The arrow keys are about what has the focus. */
import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { managementCommands, nativeCommand } from '@/test/workflow-commands'
import { WorkflowMachineTypeContext } from '../shared/workflow-machine-type'
import { StepPicker, type StepPickerProps } from './step-picker'
import type { WorkflowCommand } from '@/shared/contracts/workflow-steps'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

const native: WorkflowCommand[] = [
  nativeCommand('machine.start', { needs: ['start'] }),
  nativeCommand('machine.shutdown', { needs: ['stop'] }),
  nativeCommand('machine.deleteSnapshot', { needs: ['snapshots'], losesData: true }),
  nativeCommand('android.installApk', { needs: ['android'] }),
  nativeCommand('android.clearPackageData', { needs: ['android'], losesData: true }),
  nativeCommand('flow.wait'),
  nativeCommand('debug.log')
]
const all = [...native, ...managementCommands]

const show = (type: WorkflowMachineType | null, props: Partial<StepPickerProps> = {}) => {
  const onPick = vi.fn()
  render(
    <WorkflowMachineTypeContext value={type}>
      <StepPicker
        commands={all}
        placement=''
        layout='popover'
        onPick={onPick}
        {...props}
      />
    </WorkflowMachineTypeContext>
  )
  return onPick
}

const search = (query: string) => {
  const field = screen.getByRole('searchbox')
  field.focus()
  fireEvent.change(field, { target: { value: query } })
}
const press = (key: string) => fireEvent.keyDown(document.activeElement ?? document.body, { key })
const rows = () => screen.getAllByRole('button', { name: /^(Add|Replace with) / }).map(row => row.dataset.stepChoice)

beforeEach(() => window.localStorage.clear())

describe('the search', () => {
  it.each([
    [null, 'create vm', 'rebroid.vm.create'],
    [null, 'vm new', 'rebroid.vm.create'],
    ['android', 'apk install', 'android.installApk'],
    [null, 'webhook delete', 'rebroid.webhook.delete'],
    ['virtual-machine', 'start vm', 'machine.start'],
    ['virtual-machine', 'delete vm', 'rebroid.vm.delete']
  ] as const)('on %s finds "%s" first', (type, query, uses) => {
    show(type)
    search(query)
    expect(rows()[0]).toBe(uses)
  })

  it('picks the first result with Enter, and remembers it', () => {
    const onPick = show(null)
    search('create vm')
    press('Enter')
    expect(onPick).toHaveBeenCalledWith('rebroid.vm.create')
    search('')
    const recent = screen.getByRole('region', { name: 'Recent' })
    expect(within(recent).getByRole('button', { name: 'Add Create virtual machine' })).toBeVisible()
  })

  it('says so when nothing matches every word', () => {
    show(null)
    search('create zebra')
    expect(screen.getByText('No step matches “create zebra”.')).toBeVisible()
  })
})

it('goes through the list with the arrow keys and back to the search', () => {
  show(null)
  search('create vm')
  press('ArrowDown')
  press('ArrowDown')
  expect(document.activeElement).toHaveAttribute('data-step-choice', rows()[1])
  press('ArrowUp')
  press('ArrowUp')
  expect(screen.getByRole('searchbox')).toHaveFocus()
})

it('opens an area in place', () => {
  show(null)
  const area = screen.getByRole('button', { name: /^Virtual machines/ })
  expect(screen.queryByRole('button', { name: 'Add Delete virtual machine' })).toBeNull()
  fireEvent.click(area)
  expect(area).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('button', { name: 'Add Delete virtual machine' })).toHaveAccessibleDescription(
    /Can lose data/
  )
})

it('opens an area as its own list on a phone, with a way back', () => {
  show(null, { layout: 'drawer' })
  fireEvent.click(screen.getByRole('button', { name: /^Virtual machines/ }))
  expect(screen.queryByRole('heading', { name: 'Manage' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'All steps' }))
  expect(screen.getByRole('button', { name: /^Virtual machines/ })).toHaveFocus()
})

it('keeps a step that cannot be used in the list, with the reason', () => {
  const commands = [
    nativeCommand('debug.log', { unavailable: { reason: 'administrator', detail: '' } }),
    nativeCommand('flow.wait')
  ]
  const onPick = show(null, { commands })
  search('log')
  const row = screen.getByRole('button', { name: 'Add Write to run log' })
  expect(row).toHaveAttribute('aria-disabled', 'true')
  expect(row).toHaveAccessibleDescription('For administrators only')
  fireEvent.click(row)
  expect(onPick).not.toHaveBeenCalled()
})

it('says where a step goes that needs a machine, once somebody searches for it', () => {
  const onPick = show(null)
  expect(screen.queryByRole('button', { name: 'Add Install APK' })).toBeNull()
  search('apk')
  const row = screen.getByRole('button', { name: 'Add Install APK' })
  expect(row).toHaveAccessibleDescription(/On other machines/)
  expect(rows().at(-1)).toBe('android.installApk')
  fireEvent.click(row)
  expect(onPick).not.toHaveBeenCalled()
})

it('lists one step where two do the same on the machine of the workflow', () => {
  show('virtual-machine')
  search('start virtual machine')
  expect(rows()).toContain('machine.start')
  expect(rows()).not.toContain('rebroid.vm.start')
})

it('leaves the blocks out when it replaces a step, and marks that one', () => {
  show('android', { replaces: 'debug.log' })
  expect(screen.queryByRole('button', { name: /Condition/ })).toBeNull()
  expect(screen.getAllByRole('button', { name: 'Replace with Write to run log' })[0]).toHaveAttribute(
    'aria-current',
    'true'
  )
})

it('says what a step does to a container', () => {
  const shutdown = nativeCommand('machine.shutdown', {
    on: { container: { description: 'Stops it.', losesData: true } }
  })
  show('docker', { commands: [shutdown] })
  expect(screen.getByRole('button', { name: 'Add Shut down machine' })).toHaveAccessibleDescription(
    /^Stops the container\. .*Can lose data$/
  )
})
