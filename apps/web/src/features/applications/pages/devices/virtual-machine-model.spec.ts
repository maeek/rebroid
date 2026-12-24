import { expect, it } from 'vitest'
import { matchesInventory, readFilters } from '@/shared/model/machines/machine-inventory'
import { toVirtualMachineListItems } from '@/shared/model/machines/machine-list-item'
import { inventoryPreviewVirtualMachines } from '@/shared/model/machines/virtual-machine-preview-data'
import { virtualMachineModel } from './virtual-machine-model'

it('finds virtual machines by kind, host, tag, name, note, state and owner', () => {
  const { machines, hosts } = inventoryPreviewVirtualMachines
  const vms = toVirtualMachineListItems(machines, hosts, { 'another-owner': 'Alex Kim' })
  const names = (search: string) =>
    vms
      .filter(item =>
        matchesInventory(item, virtualMachineModel, readFilters(new URLSearchParams(search)), 'preview-owner')
      )
      .map(item => item.name)
  expect(names('source=vm')).toHaveLength(vms.length)
  expect(names('source=managed')).toEqual([])
  expect(names('host=lab-2')).toEqual(['Lab desktop'])
  expect(names('tag=linux')).toEqual(['Build server'])
  expect(names('q=nightly')).toEqual(['Build server'])
  expect(names('q=ci-runner')).toEqual(['Build server'])
  expect(names('status=stopped')).toEqual(['Windows 11 test', 'guest-kiosk'])
  expect(names('owner=others')).toEqual(['guest-kiosk'])
})
