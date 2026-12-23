import { expect, it } from 'vitest'
import { availableTypes, runMachine, workflowMachineKey, workflowMachineLookup } from './workflow-machine'
import type { WorkflowMachine } from '@/shared/contracts/automation'

const uuid = '7d1c0c5e-0000-4000-8000-000000000001'
const machines: WorkflowMachine[] = [
  { kind: 'managed', id: 'app', name: 'Pixel' },
  { kind: 'virtual-machine', hostId: 'lab', id: uuid, name: 'Build server', icon: null },
  { kind: 'virtual-machine', hostId: 'attic', id: uuid, name: 'Copy of the build server', icon: null }
]

it('finds a virtual machine by its host and its UUID together', () => {
  const { nameOf } = workflowMachineLookup(machines)
  const run = { targetKind: 'virtual-machine' as const, targetDeviceId: uuid }
  expect(nameOf({ ...run, targetHostId: 'lab' })).toBe('Build server')
  expect(nameOf({ ...run, targetHostId: 'attic' })).toBe('Copy of the build server')
  expect(nameOf({ ...run, targetHostId: 'gone' })).toBe(uuid)
})

it('never takes a virtual machine for a device with the same id', () => {
  const { of } = workflowMachineLookup([{ kind: 'managed', id: uuid, name: 'Pixel' }])
  expect(of({ targetKind: 'virtual-machine', targetDeviceId: uuid, targetHostId: 'lab' })).toBeUndefined()
  expect(workflowMachineKey(runMachine({ targetKind: 'managed', targetDeviceId: uuid }))).toBe(`managed:${uuid}`)
})

it('offers Android with either of its features, and when nothing is on', () => {
  const on = (...keys: string[]) => availableTypes({ 'virtual-machines:view': true }, key => keys.includes(key))
  expect(on('feature.external-devices', 'feature.virtual-machines')).toEqual(['android', 'virtual-machine'])
  expect(on('feature.virtual-machines')).toEqual(['virtual-machine'])
  expect(on()).toEqual(['android'])
})

it('offers virtual machines only to an account that may see them', () => {
  expect(availableTypes({ 'automations:manage': true }, () => true)).toEqual(['android'])
  expect(availableTypes({ 'automations:manage': true }, key => key === 'feature.virtual-machines')).toEqual(['android'])
})
