import { DeviceInventory } from './device-inventory'
import { inventoryPreviewExternal, inventoryPreviewManaged } from './inventory-preview-data'
const owner = inventoryPreviewManaged.currentOwnerUserId
export const InventoryPreview = ({
  partial = false,
  outage = false,
  empty = false,
  enrollOnly = false,
  snapshots = false
}: {
  empty?: boolean
  outage?: boolean
  partial?: boolean
  enrollOnly?: boolean
  snapshots?: boolean
}) => (
  <DeviceInventory
    managed={{
      ...inventoryPreviewManaged,
      orchestratorError: outage ? 'Unavailable' : null,
      appsLoadedAt: outage ? undefined : 1,
      apps: empty ? [] : inventoryPreviewManaged.apps,
      canCreate: !enrollOnly,
      canViewSnapshots: snapshots
    }}
    externalError={partial || outage}
    external={
      partial || outage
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
