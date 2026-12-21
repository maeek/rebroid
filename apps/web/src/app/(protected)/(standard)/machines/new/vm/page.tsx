import { redirect } from 'next/navigation'
import { TemplateGallery } from '@/features/virtual-machines/provisioning/template-gallery'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { requireFeature } from '@/server/orchestrator/features'
import { readMachineTemplates } from '@/server/orchestrator/virtual-machines/provisioning-reads'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'

export default async function NewVirtualMachinePage() {
  await requireFeature('feature.virtual-machines')
  const user = await getCurrentUserContext()
  if (!virtualMachineAbilities(user.permissions, user.isPlatformAdmin).create) redirect('/machines')
  return (
    <TemplateGallery
      initial={await readMachineTemplates()}
      isAdmin={user.isPlatformAdmin}
    />
  )
}
