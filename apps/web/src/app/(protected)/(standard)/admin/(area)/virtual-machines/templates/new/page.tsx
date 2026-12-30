import { loadNewMachineHosts } from '@/features/virtual-machines/provisioning/new-machine-hosts.server'
import { TemplateEditorPage } from '@/features/virtual-machines/provisioning/template-editor-page'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/virtual-machines/templates/new')

export default async function NewVirtualMachineTemplatePage() {
  await requireFeature('feature.virtual-machines')
  const hosts = await loadNewMachineHosts()
  return (
    <TemplateEditorPage
      template={null}
      hosts={hosts}
    />
  )
}
