import { TemplateEditorPage } from '@/features/virtual-machines/provisioning/template-editor-page'
import { requireFeature } from '@/server/orchestrator/features'
import { readMachineTemplate } from '@/server/orchestrator/virtual-machines/provisioning-reads'
import { readHosts } from '@/server/orchestrator/virtual-machines/reads'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/virtual-machines/templates/[id]')

export default async function VirtualMachineTemplatePage({ params }: { params: Promise<{ id: string }> }) {
  await requireFeature('feature.virtual-machines')
  const { id } = await params
  const [template, hosts] = await Promise.all([readMachineTemplate(id), readHosts()])
  return (
    <TemplateEditorPage
      template={template}
      hosts={hosts.map(host => ({ id: host.id, name: host.name, connected: host.state.state === 'connected' }))}
    />
  )
}
