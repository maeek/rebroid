import { getTranslations } from 'next-intl/server'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { RuntimeImageBuilderPageClient } from './page-client'
import { loadRuntimeImageBuilderPageData } from './page-data.server'

export const CustomRuntimeImageBuilderPageEntry = async () => {
  const [t, pages] = await Promise.all([
    getTranslations('platformImageBuilder.page'),
    getTranslations('shell.navigation.pages')
  ])
  return (
    <OrchestratorPageBoundary
      load={loadRuntimeImageBuilderPageData}
      fallback={requestId => (
        <PlatformRouteUnavailable
          requestId={requestId}
          title={t('customTitle')}
          description={t('customUnavailableDescription')}
          section={{ label: pages('docker') }}
          trail={[
            { label: pages('images'), href: '/runtime/images' },
            { label: t('breadcrumb'), href: '/runtime/images/build' }
          ]}
          breadcrumbLabel={t('customBuilder')}
        />
      )}
    >
      {data => <RuntimeImageBuilderPageClient {...data} />}
    </OrchestratorPageBoundary>
  )
}
