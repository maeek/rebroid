import { describe, expect, it } from 'vitest'
import { matchesInventory, readFilters } from '@/shared/model/machines/machine-inventory'
import { externalDeviceAction, externalDeviceModel } from './external-device-model'
import { inventoryPreviewExternal as external, inventoryPreviewManaged as managed } from './inventory-preview-data'

const access = { userId: managed.currentOwnerUserId, canConnect: true, canEnroll: true, externalEnabled: true }
const find = (search: string) =>
  external.filter(device =>
    matchesInventory(device, externalDeviceModel, readFilters(new URLSearchParams(search)), access.userId)
  )

describe('external devices in the machine list', () => {
  it('finds a device by its name, connection state and owner', () => {
    expect(find('q=warehouse')).toContain(external[0])
    expect(find('source=external&status=verification&owner=mine')).toEqual([external[2]])
    expect(find('source=external&owner=others')).toEqual([external[3]])
  })
  it('leaves devices out of the other kinds and of a host or tag filter', () => {
    expect(find('q=stocktake&source=managed')).toEqual([])
    expect(find('source=vm')).toEqual([])
    expect(find('host=lab-2')).toEqual([])
    expect(find('tag=linux')).toEqual([])
  })
  it('keeps verified-screen, reconnect and verify actions distinct', () => {
    expect(externalDeviceAction(external[0], access).href).toContain('attachment=')
    expect(externalDeviceAction(external[1], access).action).toBe('reconnect')
    expect(externalDeviceAction(external[2], access).action).toBe('verify')
    expect(externalDeviceAction(external[3], access).action).toBe('details')
    expect(externalDeviceAction(external[0], { ...access, canConnect: false }).action).toBe('details')
    expect(externalDeviceAction(external[2], { ...access, canEnroll: false }).action).toBe('details')
  })
})
