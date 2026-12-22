import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { DeviceInventory } from './device-inventory'
import {
  inventoryPreviewExternal,
  inventoryPreviewManaged,
  inventoryPreviewVirtualMachineInventory
} from './inventory-preview-data'
import type { VirtualMachineInventory } from '@/shared/model/machines/virtual-machine-inventory'
const owner = inventoryPreviewManaged.currentOwnerUserId
const resolveVirtualMachines = (
  value: VirtualMachineInventory | 'hidden' | 'ready' | 'outage',
  admin: boolean
): VirtualMachineInventory => {
  if (value === 'ready') return inventoryPreviewVirtualMachineInventory({ admin })
  if (value === 'outage') return { status: 'unavailable', abilities: virtualMachineAbilities({}, admin) }
  return value === 'hidden' ? { status: 'hidden' } : value
}
export const InventoryPreview = ({
  partial = false,
  outage = false,
  empty = false,
  enrollOnly = false,
  snapshots = false,
  virtualMachines = 'hidden',
  admin = true
}: {
  /** `ready` lists a mixed inventory of machines, `outage` fails their read, `hidden` leaves them out. */
  virtualMachines?: VirtualMachineInventory | 'hidden' | 'ready' | 'outage'
  admin?: boolean
  empty?: boolean
  outage?: boolean
  partial?: boolean
  enrollOnly?: boolean
  snapshots?: boolean
}) => (
  <FeatureFlagsProvider>
    <DeviceInventory
      live={false}
      virtualMachines={resolveVirtualMachines(virtualMachines, admin)}
      addable={[
        ...(enrollOnly ? [] : (['android'] as const)),
        ...(virtualMachines === 'hidden' ? [] : (['virtual-machine'] as const)),
        'external'
      ]}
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
  </FeatureFlagsProvider>
)
