import { describe, expect, it } from 'vitest'
import { addDeviceAction } from '@/shared/model/applications/add-device-action'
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
})
