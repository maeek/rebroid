import { galleryPreviewApplications } from '@/features/applications/list/apps-gallery-preview-data'
import { toAppGalleryItem } from '@/shared/contracts/application-gallery'
import { inventoryPreviewVirtualMachines } from '@/shared/model/machines/virtual-machine-preview-data'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import type { ExternalDevice } from '@/shared/contracts/external-device'
import type { VirtualMachineList } from '@/shared/contracts/virtual-machines'
import type { VirtualMachineInventory } from '@/shared/model/machines/virtual-machine-inventory'
const owner = 'preview-owner'
export const inventoryPreviewManaged = {
  apps: galleryPreviewApplications.map((row, index) =>
    toAppGalleryItem({
      ...row,
      ownerUserId: owner,
      name: index === 0 ? 'Warehouse scanner' : row.name,
      apkLabel: index === 0 ? 'Stocktake' : null,
      apkPackageName: index === 0 ? 'org.warehouse.stocktake' : null,
      status: index === 0 ? 'running' : 'stopped',
      lifecycleStage: index === 0 ? 'ready' : 'stopped',
      ...(index === 2 ? ({ status: 'error', lifecycleStage: 'error' } as const) : {}),
      // One device per gateway state the grid tells apart: carrying traffic, and down.
      ...(index === 3 ? { egressRoute: { gatewayId: 'gw-se', gatewayName: 'Sweden VPN', state: 'connected' } } : {}),
      ...(index === 4 ? { egressRoute: { gatewayId: 'gw-nl', gatewayName: 'Netherlands', state: 'tunnel-down' } } : {})
    })
  ),
  currentOwnerUserId: owner,
  androidEnabled: true,
  canCreate: true,
  canStart: true,
  canStop: true,
  canDelete: true,
  canViewSnapshots: false,
  canFilterByOwner: true,
  appsLoadedAt: 1,
  orchestratorError: null,
  initialSettings: defaultOrchestratorUiSettings
}
export const inventoryPreviewExternal: ExternalDevice[] = [
  'Warehouse scanner',
  'Lab phone',
  'Checkout VM',
  'Review phone for the evening warehouse shift'
].map((name, index) => ({
  kind: 'external',
  name,
  id: '00000000-0000-4000-8000-' + String(index + 1).padStart(12, '0'),
  createdAt: '2026-01-01T12:00:00Z',
  ownerUserId: index === 3 ? 'another-owner' : owner,
  transport: 'tcp',
  remembered: false,
  rememberedUntil: null,
  unattendedConnect: false,
  connection: {
    state: (['ready', 'disconnected', 'awaiting_verification', 'ready'] as const)[index],
    attachmentId: index === 0 || index === 3 ? '00000000-0000-4000-8000-000000000004' : null,
    attemptId: index === 2 ? '00000000-0000-4000-8000-000000000008' : null,
    observedAt: null,
    failure: null,
    // A landscape VM shows how wide screens take two gallery columns.
    displaySize: index === 2 ? { width: 1920, height: 1080 } : undefined,
    ...(index === 0 && {
      virtualDisplays: true,
      profile: {
        manufacturer: 'Google',
        model: 'Pixel 9',
        androidRelease: '16',
        sdk: '36',
        extraDisplay: 'second' as const
      }
    })
  }
}))

export const inventoryPreviewVirtualMachineInventory = (
  overrides: { admin?: boolean; list?: VirtualMachineList } = {}
): Extract<VirtualMachineInventory, { status: 'ready' }> => ({
  status: 'ready',
  abilities: virtualMachineAbilities({}, overrides.admin ?? true),
  list: overrides.list ?? inventoryPreviewVirtualMachines,
  ownerNames: { 'another-owner': 'Alex Kim' },
  loadedAt: 1
})
