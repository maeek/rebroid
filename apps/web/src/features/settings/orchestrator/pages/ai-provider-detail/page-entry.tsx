import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { OrchestratorAiProviderEditPageClient } from '../../ai-providers/orchestrator-ai-provider-edit-page-client'
import { getAiProviderDetailPageData } from './page-data.server'

type AiProviderDetailPageEntryProps = {
  params: Promise<{ providerId: string }>
}

export default async function AiProviderDetailPageEntry({ params }: AiProviderDetailPageEntryProps) {
  const { providerId } = await params
  const t = await getTranslations('settingsOrchestrator')
  return (
    <OrchestratorPageBoundary
      load={health => getAiProviderDetailPageData(providerId, health)}
      fallback={requestId => (
        <PlatformRouteUnavailable
          page='/admin/integrations/ai-providers/[providerId]'
          requestId={requestId}
          description={t('ai.providerDescription')}
        />
      )}
    >
      {({ provider, containerId }) => {
        if (!provider) notFound()
        return (
          <OrchestratorAiProviderEditPageClient
            key={provider.id}
            initialProvider={provider}
            containerId={containerId}
          />
        )
      }}
    </OrchestratorPageBoundary>
  )
}
