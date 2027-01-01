import { redirect } from 'next/navigation'
import { WorkspaceChoices } from '@/features/container-workspaces/create/workspace-choices'
import { AddDeviceChooser } from '@/features/machines/add-device-chooser'
import { VirtualMachineChoices } from '@/features/virtual-machines/provisioning/virtual-machine-choices'
import { loadAddableKinds } from '@/server/orchestrator/addable-kinds'
import { readContainerWorkspaces, readWorkspaceTemplates } from '@/server/orchestrator/container-workspaces/reads'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readMachineTemplates } from '@/server/orchestrator/virtual-machines/provisioning-reads'
import { streamed } from '@/server/streamed'
import { newMachineDestination } from '@/shared/model/machines/machine-kinds'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import { pagePath } from '@/shared/navigation/path'

export const generateMetadata = pageMetadata('/machines/new')

const VirtualMachines = async () => (
  <VirtualMachineChoices templates={await streamed(readOrchestratorPage(readMachineTemplates))} />
)

const Apps = async ({ userId }: { userId: string }) => {
  const [templates, workspaces] = await Promise.all([
    streamed(readOrchestratorPage(readWorkspaceTemplates)),
    streamed(readOrchestratorPage(readContainerWorkspaces))
  ])
  return (
    <WorkspaceChoices
      templates={templates}
      workspaces={workspaces}
      userId={userId}
    />
  )
}

export default async function NewMachinePage() {
  const user = await getCurrentUserContext()
  const kinds = await loadAddableKinds(user)
  const destination = newMachineDestination(kinds)
  if (destination !== pagePath('/machines/new')) redirect(destination ?? pagePath('/machines'))
  return (
    <AddDeviceChooser
      kinds={kinds}
      virtualMachines={<VirtualMachines />}
      apps={<Apps userId={user.ownerUserId} />}
    />
  )
}
