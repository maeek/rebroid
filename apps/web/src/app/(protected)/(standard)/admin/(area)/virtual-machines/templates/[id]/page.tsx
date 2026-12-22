import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { TemplateEditorPage } from '@/features/virtual-machines/provisioning/template-editor-page'
import { requireFeature } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readMachineTemplate } from '@/server/orchestrator/virtual-machines/provisioning-reads'
import { readHosts } from '@/server/orchestrator/virtual-machines/reads'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import { pagePath } from '@/shared/navigation/path'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'

export const generateMetadata = pageMetadata('/admin/virtual-machines/templates/[id]')

export default async function VirtualMachineTemplatePage({ params }: { params: Promise<{ id: string }> }) {
  await requireFeature('feature.virtual-machines')
  const { id } = await params
  const result = await readOrchestratorPage(() => Promise.all([readMachineTemplate(id), readHosts()]), {
    allowMissing: true
  })
  if (!result.ok && result.failure.kind === 'missing') notFound()
  if (!result.ok) {
    const t = await getTranslations('virtualMachines.templates')
    return (
      <PlatformRouteUnavailable
        page='/admin/virtual-machines/templates/[id]'
        description={t('description')}
        requestId={result.failure.requestId}
        backAction={{ label: t('title'), href: pagePath('/admin/virtual-machines/templates') }}
      />
    )
  }
  const [template, hosts] = result.data
  return (
    <TemplateEditorPage
      template={template}
      hosts={hosts.map(host => ({ id: host.id, name: host.name, connected: host.state.state === 'connected' }))}
    />
  )
}
