import { describe, expect, it } from 'vitest'
import { matchesInventory, readFilters } from '@/shared/model/machines/machine-inventory'
import { inventoryPreviewManaged as managed } from './inventory-preview-data'
import { managedDeviceAction, managedDeviceModel, packageMatch } from './managed-device-model'

const userId = managed.currentOwnerUserId
const find = (search: string) =>
  managed.apps.filter(device =>
    matchesInventory(device, managedDeviceModel, readFilters(new URLSearchParams(search)), userId)
  )

describe('managed devices in the machine list', () => {
  it('finds a device by its name or its APK, and identifies the matched APK field', () => {
    expect(find('q=warehouse')).toContain(managed.apps[0])
    expect(find('q=stocktake&source=managed')).toEqual([managed.apps[0]])
    expect(packageMatch(managed.apps[0], 'stocktake')).toEqual({ field: 'apk', value: 'Stocktake' })
    expect(packageMatch(managed.apps[0], 'org.warehouse')).toEqual({
      field: 'package',
      value: 'org.warehouse.stocktake'
    })
  })
  it('leaves devices out of the other kinds and of a host or tag filter', () => {
    expect(find('source=vm')).toEqual([])
    expect(find('host=lab-2')).toEqual([])
    expect(find('tag=linux')).toEqual([])
  })
  it('keeps Start and the live screen distinct', () => {
    const access = { userId, canStart: true }
    expect(managedDeviceAction(managed.apps[1], access)).toEqual({ action: 'start', href: null })
    expect(managedDeviceAction(managed.apps[0], access).action).toBe('openLiveScreen')
  })
})
