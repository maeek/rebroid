import { describe, expect, it } from 'vitest'
import { matchesInventory, readFilters } from '@/shared/model/machines/machine-inventory'
import { externalDeviceModel } from './external-device-model'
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
})
