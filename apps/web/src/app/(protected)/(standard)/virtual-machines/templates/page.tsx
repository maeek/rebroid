import { TemplatesPage } from '@/features/virtual-machines/provisioning/templates-page'
import { requireFeature } from '@/server/orchestrator/features'
import { readMachineTemplates } from '@/server/orchestrator/virtual-machines/provisioning-reads'
import { readHosts } from '@/server/orchestrator/virtual-machines/reads'

export default async function VirtualMachineTemplatesPage() {
  await requireFeature('feature.virtual-machines')
  const [templates, hosts] = await Promise.all([readMachineTemplates(), readHosts()])
  return (
    <TemplatesPage
      initial={templates}
      hostNames={Object.fromEntries(hosts.map(host => [host.id, host.name]))}
    />
  )
}
