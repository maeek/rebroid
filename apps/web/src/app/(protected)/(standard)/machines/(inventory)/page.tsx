import { unstable_rethrow } from 'next/navigation'
import { getAppsListPageData } from '@/features/applications/pages/apps-list/page-data.server'
import { loadContainerWorkspaceInventory } from '@/features/container-workspaces/inventory/container-workspace-inventory.server'
import { loadRemoteDesktopInventory } from '@/features/remote-desktops/inventory/remote-desktop-inventory.server'
import { loadVirtualMachineInventory } from '@/features/virtual-machines/inventory/virtual-machine-inventory.server'
import { PublicActionError } from '@/server/errors/public-action-error'
import { loadAddableKinds } from '@/server/orchestrator/addable-kinds'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadExternalDeviceInventory } from '@/server/orchestrator/external-devices/operations'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { listStoredRecentApps } from '@/server/recent-apps/store'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { toVirtualMachineListItems } from '@/shared/model/machines/machine-list-item'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import { MachineInventory } from './machine-inventory'

export const generateMetadata = pageMetadata('/machines')

/** Not being allowed to see external devices is no failure, but not knowing whether they are on is. */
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

export default async function MachinesPage() {
  const [user, flags] = await Promise.all([getCurrentUserContext(), loadFeatureFlags()])
  const [managed, external, virtualMachines, containerWorkspaces, remoteDesktops, addable] = await Promise.all([
    getAppsListPageData(),
    readExternalInventory(flags),
    loadVirtualMachineInventory(user),
    loadContainerWorkspaceInventory(user),
    loadRemoteDesktopInventory(user),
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
  // The orchestrator remembers when a container was last watched, almost always by its owner.
  if (containerWorkspaces.status === 'ready')
    for (const { id, ownerUserId, lastViewedAt } of containerWorkspaces.list.workspaces)
      if (lastViewedAt && ownerUserId === managed.currentOwnerUserId) openedAt[id] = Date.parse(lastViewedAt)
  // So it does for a remote desktop.
  if (remoteDesktops.status === 'ready')
    for (const { id, ownerUserId, lastOpenedAt } of remoteDesktops.list.remoteDesktops)
      if (lastOpenedAt && ownerUserId === managed.currentOwnerUserId) openedAt[id] = Date.parse(lastOpenedAt)
  return (
    <MachineInventory
      key={managed.currentOwnerUserId + (managed.canFilterByOwner ? '/admin' : '/own')}
      managed={managed}
      {...external}
      virtualMachines={virtualMachines}
      containerWorkspaces={containerWorkspaces}
      remoteDesktops={remoteDesktops}
      addable={addable}
      openedAt={openedAt}
    />
  )
}
