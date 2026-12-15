import { useTranslations } from 'next-intl'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { RuntimeImageBuilderPageClient } from './page-client'
import { loadRuntimeImageBuilderPageData } from './page-data.server'

export const CustomRuntimeImageBuilderPageEntry = () => {
  const t = useTranslations('platformImageBuilder.page')
  const pages = useTranslations('shell.navigation.pages')
  return (
    <OrchestratorPageBoundary
      load={loadRuntimeImageBuilderPageData}
      fallback={requestId => (
        <PlatformRouteUnavailable
          requestId={requestId}
          title={t('customTitle')}
          description={t('customUnavailableDescription')}
          section={{ label: pages('docker') }}
          trail={[{ label: pages('images'), href: '/runtime/images' }]}
        />
      )}
    >
      {data => <RuntimeImageBuilderPageClient {...data} />}
    </OrchestratorPageBoundary>
  )
}
