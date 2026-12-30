import { getTranslations } from 'next-intl/server'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { MetricsPageClient } from './page-client'
import { getMetricsPageData } from './page-data.server'

export default async function MetricsPageEntry() {
  const result = await getMetricsPageData()
  if (!result.ok) {
    const t = await getTranslations('platformMetricSettings.page')
    return (
      <PageLoadFailure
        title={t('unavailableTitle')}
        description={t('unavailableDescription')}
        failure={result.failure}
      />
    )
  }
  return <MetricsPageClient initialSettings={result.data} />
}
