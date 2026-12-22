import { redirect } from 'next/navigation'
import { TemplateGallery } from '@/features/virtual-machines/provisioning/template-gallery'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { requireFeature } from '@/server/orchestrator/features'
import { readMachineTemplates } from '@/server/orchestrator/virtual-machines/provisioning-reads'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import { pagePath } from '@/shared/navigation/path'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'

export const generateMetadata = pageMetadata('/machines/new/vm')

export default async function NewVirtualMachinePage() {
  await requireFeature('feature.virtual-machines')
  const user = await getCurrentUserContext()
  if (!virtualMachineAbilities(user.permissions, user.isPlatformAdmin).create) redirect(pagePath('/machines'))
  return (
    <TemplateGallery
      initial={await readMachineTemplates()}
      isAdmin={user.isPlatformAdmin}
    />
  )
}
