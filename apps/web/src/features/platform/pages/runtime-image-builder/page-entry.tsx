import { useTranslations } from 'next-intl'
import { OrchestratorPageBoundary } from '@/server/orchestrator/orchestrator-page-boundary'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { RuntimeGappsImageBuilderPageClient } from './gapps-page-client'
import { loadRuntimeGappsBuilderPageData } from './gapps-page-data.server'

export const RuntimeImageBuilderPageEntry = ({ uploadedApkId }: { uploadedApkId?: string } = {}) => {
  const t = useTranslations('platformImageBuilder.page')
  const pages = useTranslations('shell.navigation.pages')
  return (
    <OrchestratorPageBoundary
      load={loadRuntimeGappsBuilderPageData}
      fallback={requestId => (
        <PlatformRouteUnavailable
          requestId={requestId}
          title={t('gappsTitle')}
          description={t('gappsUnavailableDescription')}
          section={{ label: pages('docker') }}
          trail={[{ label: pages('images'), href: '/runtime/images' }]}
        />
      )}
    >
      {data => (
        <RuntimeGappsImageBuilderPageClient
          {...data}
          uploadedApkId={uploadedApkId}
        />
      )}
    </OrchestratorPageBoundary>
  )
}
