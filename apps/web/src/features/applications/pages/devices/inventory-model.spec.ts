import { describe, expect, it } from 'vitest'
import { addDeviceAction } from '@/shared/model/applications/add-device-action'
import { toVirtualMachineListItems } from '@/shared/model/machines/machine-list-item'
import { inventoryPreviewVirtualMachines } from '@/shared/model/machines/virtual-machine-preview-data'
import { deviceAction, matchesInventory, packageMatch, readFilters } from './inventory-model'
import { inventoryPreviewExternal as external, inventoryPreviewManaged as managed } from './inventory-preview-data'

const access = {
  userId: managed.currentOwnerUserId,
  canStart: true,
  canConnect: true,
  canEnroll: true,
  externalEnabled: true
}
const find = (search: string) =>
  [...managed.apps, ...external].filter(device =>
    matchesInventory(device, readFilters(new URLSearchParams(search)), access.userId)
  )
describe('authorized device inventory', () => {
  it('returns managed and external devices by one name, and identifies the matched APK field', () => {
    expect(find('q=warehouse').map(device => device.kind)).toContain('managed')
    expect(find('q=warehouse').map(device => device.kind)).toContain('external')
    expect(find('q=stocktake&source=managed')).toEqual([managed.apps[0]])
    expect(packageMatch(managed.apps[0], 'stocktake')).toEqual({ field: 'apk', value: 'Stocktake' })
    expect(packageMatch(managed.apps[0], 'org.warehouse')).toEqual({
      field: 'package',
      value: 'org.warehouse.stocktake'
    })
    expect(find('source=external&status=verification&owner=mine')).toEqual([external[2]])
    expect(find('source=external&owner=others')).toEqual([external[3]])
  })
  it('keeps Start, verified-screen, reconnect and verify actions distinct', () => {
    expect(deviceAction(managed.apps[1], access)).toEqual({ action: 'start', href: null })
    expect(deviceAction(managed.apps[0], access).action).toBe('openLiveScreen')
    expect(deviceAction(external[0], access).href).toContain('attachment=')
    expect(deviceAction(external[1], access).action).toBe('reconnect')
    expect(deviceAction(external[2], access).action).toBe('verify')
    expect(deviceAction(external[3], access).action).toBe('details')
    expect(deviceAction(external[0], { ...access, canConnect: false }).action).toBe('details')
    expect(deviceAction(external[2], { ...access, canEnroll: false }).action).toBe('details')
  })
  it('shows only authorized creation paths', () => {
    expect(addDeviceAction(true, true)?.href).toBe('/machines/new/android')
    expect(addDeviceAction(true, false)?.href).toBe('/machines/new/android?kind=managed')
    expect(addDeviceAction(false, true)?.href).toBe('/machines/new/android?kind=external')
    expect(addDeviceAction(false, false)).toBeNull()
  })
  it('treats a virtual machine as its own kind, with host, tag and search filters that devices never match', () => {
    const vms = toVirtualMachineListItems(
      inventoryPreviewVirtualMachines.machines,
      inventoryPreviewVirtualMachines.hosts,
      {
        'another-owner': 'Alex Kim'
      }
    )
    const names = (search: string) =>
      [...managed.apps, ...external, ...vms]
        .filter(device => matchesInventory(device, readFilters(new URLSearchParams(search)), access.userId))
        .filter(device => device.kind === 'vm')
        .map(device => device.name)
    expect(names('source=vm')).toHaveLength(vms.length)
    expect(names('source=managed')).toEqual([])
    expect(names('host=lab-2')).toEqual(['Lab desktop'])
    expect(names('tag=linux')).toEqual(['Build server'])
    expect(names('q=nightly')).toEqual(['Build server'])
    expect(names('q=ci-runner')).toEqual(['Build server'])
    expect(names('status=stopped')).toEqual(['Windows 11 test', 'guest-kiosk'])
    expect(names('owner=others')).toEqual(['guest-kiosk'])
    expect(
      [...managed.apps, ...external].filter(device =>
        matchesInventory(device, readFilters(new URLSearchParams('host=lab-2')), access.userId)
      )
    ).toEqual([])
    expect(deviceAction(vms[0], access)).toEqual({ action: 'details', href: vms[0].href })
  })
})
