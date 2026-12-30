import { loadNewMachineHosts } from '@/features/virtual-machines/provisioning/new-machine-hosts.server'
import { TemplatesPage } from '@/features/virtual-machines/provisioning/templates-page'
import { requireFeature } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readMachineTemplates } from '@/server/orchestrator/virtual-machines/provisioning-reads'
import { streamed } from '@/server/streamed'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/virtual-machines/templates')

export default async function VirtualMachineTemplatesPage() {
  await requireFeature('feature.virtual-machines')
  const [templates, hosts] = await Promise.all([
    streamed(readOrchestratorPage(readMachineTemplates)),
    loadNewMachineHosts()
  ])
  return (
    <TemplatesPage
      source={templates}
      hosts={hosts}
    />
  )
}
