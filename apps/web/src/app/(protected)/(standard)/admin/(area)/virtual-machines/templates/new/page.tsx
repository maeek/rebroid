import { TemplateEditorPage } from '@/features/virtual-machines/provisioning/template-editor-page'
import { requireFeature } from '@/server/orchestrator/features'
import { readHosts } from '@/server/orchestrator/virtual-machines/reads'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/virtual-machines/templates/new')

export default async function NewVirtualMachineTemplatePage() {
  await requireFeature('feature.virtual-machines')
  const hosts = await readHosts()
  return (
    <TemplateEditorPage
      template={null}
      hosts={hosts.map(host => ({ id: host.id, name: host.name, connected: host.state.state === 'connected' }))}
    />
  )
}
