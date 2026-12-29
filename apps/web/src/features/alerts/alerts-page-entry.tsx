import type { ReactNode } from 'react'
import { getTranslations } from 'next-intl/server'
import { readAlertPages } from '@/server/orchestrator/alerts/reads'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { AlertsPage } from './alerts-page'

/** The frame of the alert pages: one read for every section. */
export const AlertsPageEntry = async ({ children }: { children: ReactNode }) => {
  const result = await readOrchestratorPage(readAlertPages)
  if (result.ok) return <AlertsPage {...result.data}>{children}</AlertsPage>
  const t = await getTranslations('alerts')
  return (
    <PlatformRouteUnavailable
      page='/admin/system/alerts'
      description={t('description')}
      requestId={result.failure.requestId}
    />
  )
}
