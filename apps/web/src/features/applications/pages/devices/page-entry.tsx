import { unstable_rethrow } from 'next/navigation'
import { PublicActionError } from '@/server/errors/public-action-error'
import { loadAddableKinds } from '@/server/orchestrator/addable-kinds'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadExternalDeviceInventory } from '@/server/orchestrator/external-devices/operations'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { listStoredRecentApps } from '@/server/recent-apps/store'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { toVirtualMachineListItems } from '@/shared/model/machines/machine-list-item'
import { getAppsListPageData } from '../apps-list/page-data.server'
import { DeviceInventory } from './device-inventory'
import { loadVirtualMachineInventory } from './virtual-machine-inventory.server'

async function readExternalInventory(flags: Awaited<ReturnType<typeof loadFeatureFlags>>) {
  if (!flags) return { external: null, externalError: true }
  if (!isFeatureEffective(flags, 'feature.external-devices')) return { external: null, externalError: false }
  try {
    return { external: await loadExternalDeviceInventory(), externalError: false }
  } catch (error) {
    unstable_rethrow(error)
    return { external: null, externalError: !(error instanceof PublicActionError && error.status === 403) }
  }
}
export async function DevicesPageEntry() {
  const [user, flags] = await Promise.all([getCurrentUserContext(), loadFeatureFlags()])
  // An unreadable manifest keeps the managed list: the orchestrator still refuses what Android being off forbids.
  const androidEnabled = !flags || isFeatureEffective(flags, 'feature.android')
  const [managed, external, virtualMachines, addable] = await Promise.all([
    getAppsListPageData({ androidEnabled }),
    readExternalInventory(flags),
    loadVirtualMachineInventory(user),
    loadAddableKinds(user)
  ])
  const visibleIds = new Set(
    [
      ...managed.apps,
      ...(external.external?.devices ?? []),
      ...(virtualMachines.status === 'ready'
        ? toVirtualMachineListItems(virtualMachines.list.machines, virtualMachines.list.hosts)
        : [])
    ].map(device => device.id)
  )
  const openedAt = Object.fromEntries(
    listStoredRecentApps(managed.currentOwnerUserId)
      .filter(visit => visibleIds.has(visit.id))
      .map(visit => [visit.id, visit.openedAt])
  )
  return (
    <DeviceInventory
      key={managed.currentOwnerUserId + (managed.canFilterByOwner ? '/admin' : '/own')}
      managed={managed}
      {...external}
      virtualMachines={virtualMachines}
      addable={addable}
      openedAt={openedAt}
    />
  )
}
