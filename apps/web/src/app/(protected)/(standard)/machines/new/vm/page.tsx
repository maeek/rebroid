import { redirect } from 'next/navigation'
import { TemplateGallery } from '@/features/virtual-machines/provisioning/template-gallery'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { requireFeature } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readMachineTemplates } from '@/server/orchestrator/virtual-machines/provisioning-reads'
import { streamed } from '@/server/streamed'
import { machineKinds } from '@/shared/model/machines/machine-kinds'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import { pagePath } from '@/shared/navigation/path'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'

export const generateMetadata = pageMetadata('/machines/new/vm')

export default async function NewVirtualMachinePage() {
  await requireFeature('feature.virtual-machines')
  const user = await getCurrentUserContext()
  if (!machineKinds['virtual-machine'].mayAdd(user)) redirect(pagePath('/machines'))
  return (
    <TemplateGallery
      source={await streamed(readOrchestratorPage(readMachineTemplates))}
      isAdmin={user.isPlatformAdmin}
      mayStart={virtualMachineAbilities(user.permissions, user.isPlatformAdmin).start}
    />
  )
}
