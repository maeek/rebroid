import { getTranslations } from 'next-intl/server'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { LoggingPageClient } from './page-client'
import { getLoggingPageData } from './page-data.server'

export default async function LoggingPageEntry() {
  const result = await getLoggingPageData()
  if (!result.ok) {
    const t = await getTranslations('platformLogging.page')
    return (
      <PageLoadFailure
        title={t('unavailableTitle')}
        description={t('unavailableDescription')}
        requestId={result.failure.requestId}
        retry
      />
    )
  }
  return <LoggingPageClient initialSettings={result.data} />
}
