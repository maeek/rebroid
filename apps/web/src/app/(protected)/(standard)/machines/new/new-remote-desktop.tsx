import { redirect } from 'next/navigation'
import { NewRemoteDesktopPage } from '@/features/remote-desktops/create/new-remote-desktop-page'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { requireFeature } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readRemoteDesktops } from '@/server/orchestrator/remote-desktops/reads'
import { loadConnectableMachines } from '@/server/orchestrator/virtual-machines/connection-access'
import { streamed } from '@/server/streamed'
import { machineKinds } from '@/shared/model/machines/machine-kinds'
import { pagePath } from '@/shared/navigation/path'
import type { RemoteDesktopProtocol } from '@rebroid/core/contracts/remote-desktop-values'

/** The page of each protocol: who may open it, and what its form reads. */
export const NewRemoteDesktop = async ({ protocol }: { protocol: RemoteDesktopProtocol }) => {
  await requireFeature('feature.remote-desktops')
  const user = await getCurrentUserContext()
  if (!machineKinds['remote-desktop'].mayAdd(user)) redirect(pagePath('/machines'))
  const [available, ownMachines] = await Promise.all([
    // Without the answer the form says nothing. The page of the remote desktop does.
    streamed(readOrchestratorPage(readRemoteDesktops).then(list => !list.ok || list.data.available)),
    streamed(loadConnectableMachines())
  ])
  return (
    <NewRemoteDesktopPage
      protocol={protocol}
      available={available}
      ownMachines={ownMachines}
    />
  )
}
