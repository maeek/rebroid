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
import { streamed } from '@/server/streamed'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import { MachineInventory } from './machine-inventory'
import type { ExternalInventoryRead } from '@/features/applications/inventory/use-external-inventory'

export const generateMetadata = pageMetadata('/machines')

/** The kinds share one gallery, and one that comes late moves the others. So they get more time to come together. */
const galleryBudgetMs = 250

/** Not being allowed to see external devices is no failure, but not knowing whether they are on is. */
async function readExternalInventory(
  flags: Awaited<ReturnType<typeof loadFeatureFlags>>
): Promise<ExternalInventoryRead> {
  if (!flags) return { external: null, error: true }
  if (!isFeatureEffective(flags, 'feature.external-devices')) return { external: null, error: false }
  try {
    return { external: await loadExternalDeviceInventory(), error: false }
  } catch (error) {
    unstable_rethrow(error)
    return { external: null, error: !(error instanceof PublicActionError && error.status === 403) }
  }
}

export default async function MachinesPage() {
  const [user, flags] = await Promise.all([getCurrentUserContext(), loadFeatureFlags()])
  const [addable, managed, external, virtualMachines, containerWorkspaces, remoteDesktops] = await Promise.all([
    loadAddableKinds(user),
    streamed(getAppsListPageData(), galleryBudgetMs),
    streamed(readExternalInventory(flags), galleryBudgetMs),
    streamed(loadVirtualMachineInventory(user), galleryBudgetMs),
    streamed(loadContainerWorkspaceInventory(user), galleryBudgetMs),
    streamed(loadRemoteDesktopInventory(user), galleryBudgetMs)
  ])
  return (
    <MachineInventory
      key={user.ownerUserId + (user.isPlatformAdmin ? '/admin' : '/own')}
      account={{
        userId: user.ownerUserId,
        canFilterByOwner: user.isPlatformAdmin,
        addable,
        visits: Object.fromEntries(listStoredRecentApps(user.ownerUserId).map(visit => [visit.id, visit.openedAt]))
      }}
      sources={{ managed, external, virtualMachines, containerWorkspaces, remoteDesktops }}
    />
  )
}
