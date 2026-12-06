import { DeviceInventory } from './device-inventory'
import { inventoryPreviewExternal, inventoryPreviewManaged } from './inventory-preview-data'
const owner = inventoryPreviewManaged.currentOwnerUserId
export const InventoryPreview = ({
  partial = false,
  empty = false,
  enrollOnly = false
}: {
  empty?: boolean
  partial?: boolean
  enrollOnly?: boolean
}) => (
  <DeviceInventory
    managed={{ ...inventoryPreviewManaged, apps: empty ? [] : inventoryPreviewManaged.apps, canCreate: !enrollOnly }}
    externalError={partial}
    external={
      partial
        ? null
        : {
            devices: empty ? [] : inventoryPreviewExternal,
            canConnect: !enrollOnly,
            canEnroll: true,
            canPreview: false,
            administrator: false,
            userId: owner,
            availability: { enabled: true, status: 'available' }
          }
    }
    openedAt={{
      [inventoryPreviewManaged.apps[0].id]: 30,
      [inventoryPreviewManaged.apps[1].id]: 50,
      [inventoryPreviewExternal[0].id]: 20,
      [inventoryPreviewExternal[1].id]: 40
    }}
  />
)
