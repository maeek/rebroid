import { getTranslations } from 'next-intl/server'
import { GradientSparklesIcon } from '@/components/icons/gradient-sparkles-icon'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { OrchestratorAiProvidersPageClient } from '../../ai-providers/orchestrator-ai-providers-page-client'
import { getAiProvidersListPageData } from './page-data.server'

export default async function AiProvidersListPageEntry() {
  const { initialSettings, orchestratorError, providers } = await getAiProvidersListPageData()

  if (orchestratorError) {
    const t = await getTranslations('settingsOrchestrator')
    return (
      <PlatformRouteUnavailable
        page='/admin/integrations/ai-providers'
        leading={<GradientSparklesIcon className='size-8 max-sm:size-5' />}
        description={t('ai.unavailableDescription')}
      />
    )
  }

  return (
    <OrchestratorAiProvidersPageClient
      initialProviders={providers}
      initialSettings={initialSettings}
    />
  )
}
