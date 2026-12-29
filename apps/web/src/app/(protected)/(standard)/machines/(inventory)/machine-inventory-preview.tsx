import {
  inventoryPreviewExternal,
  inventoryPreviewManaged
} from '@/features/applications/inventory/inventory-preview-data'
import { previewContainerWorkspaceInventory } from '@/features/container-workspaces/inventory/container-workspace-inventory-preview-data'
import { previewRemoteDesktopInventory } from '@/features/remote-desktops/inventory/remote-desktop-inventory-preview-data'
import { inventoryPreviewVirtualMachineInventory } from '@/features/virtual-machines/inventory/virtual-machine-inventory-preview-data'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { MachineInventory } from './machine-inventory'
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

/** The whole Machines page with example machines. */
export const MachineInventoryPreview = ({
  partial = false,
  outage = false,
  empty = false,
  enrollOnly = false,
  snapshots = false,
  virtualMachines = 'hidden',
  containers = false,
  remoteDesktops = false,
  admin = true
}: {
  /** `ready` lists a mixed inventory, `outage` fails its read, `pending` never answers, `hidden` leaves it out. */
  virtualMachines?: VirtualMachineInventory | 'hidden' | 'ready' | 'outage' | 'pending'
  /** Lists containers too, which the page otherwise says nothing about. */
  containers?: boolean
  /** Lists remote desktops too. */
  remoteDesktops?: boolean
  admin?: boolean
  empty?: boolean
  outage?: boolean
  partial?: boolean
  enrollOnly?: boolean
  snapshots?: boolean
}) => (
  <MachineInventory
    account={{
      userId: owner,
      canFilterByOwner: inventoryPreviewManaged.canFilterByOwner,
      addable: [
        ...(enrollOnly ? [] : (['android'] as const)),
        ...(virtualMachines === 'hidden' ? [] : (['virtual-machine'] as const)),
        ...(containers ? (['container-workspace'] as const) : []),
        ...(remoteDesktops ? (['remote-desktop'] as const) : []),
        'external'
      ],
      visits: {
        [inventoryPreviewManaged.apps[0].id]: 30,
        [inventoryPreviewManaged.apps[1].id]: 50,
        [inventoryPreviewExternal[0].id]: 20,
        [inventoryPreviewExternal[1].id]: 40
      }
    }}
    sources={{
      virtualMachines:
        virtualMachines === 'pending'
          ? { pending: new Promise(() => {}) }
          : { value: resolveVirtualMachines(virtualMachines, admin) },
      containerWorkspaces: {
        value: containers ? previewContainerWorkspaceInventory({ admin }) : { status: 'hidden' }
      },
      remoteDesktops: { value: remoteDesktops ? previewRemoteDesktopInventory({ admin }) : { status: 'hidden' } },
      managed: {
        value: {
          ...inventoryPreviewManaged,
          orchestratorError: outage ? 'Unavailable' : null,
          appsLoadedAt: outage ? undefined : 1,
          apps: empty ? [] : inventoryPreviewManaged.apps,
          canViewSnapshots: snapshots
        }
      },
      external: {
        value: {
          error: partial || outage,
          external:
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
      }
    }}
  />
)
