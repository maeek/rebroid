import { redirect } from 'next/navigation'
import { NewRemoteDesktopPage } from '@/features/remote-desktops/create/new-remote-desktop-page'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { requireFeature } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readRemoteDesktops } from '@/server/orchestrator/remote-desktops/reads'
import { loadConnectableMachines } from '@/server/orchestrator/virtual-machines/connection-access'
import { machineKinds } from '@/shared/model/machines/machine-kinds'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import { pagePath } from '@/shared/navigation/path'

export const generateMetadata = pageMetadata('/machines/new/remote')

export default async function NewRemoteDesktop() {
  await requireFeature('feature.remote-desktops')
  const user = await getCurrentUserContext()
  if (!machineKinds['remote-desktop'].mayAdd(user)) redirect(pagePath('/machines'))
  const [list, ownMachines] = await Promise.all([readOrchestratorPage(readRemoteDesktops), loadConnectableMachines()])
  return (
    <NewRemoteDesktopPage
      available={!list.ok || list.data.available}
      ownMachines={ownMachines}
    />
  )
}
