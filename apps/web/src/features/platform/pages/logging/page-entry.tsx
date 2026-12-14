import { Suspense } from 'react'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { LoggingPageClient } from './page-client'
import { getLoggingPageData } from './page-data.server'
import { LoggingPageSkeleton } from './page-skeleton'

const LoggingContent = async () => {
  const result = await getLoggingPageData()
  if (!result.ok)
    return (
      <PageLoadFailure
        title='Logging settings unavailable'
        description='The log level could not be loaded from the orchestrator.'
        requestId={result.failure.requestId}
        retry
      />
    )
  return <LoggingPageClient initialSettings={result.data} />
}

export default function LoggingPageEntry() {
  return (
    <Suspense fallback={<LoggingPageSkeleton />}>
      <LoggingContent />
    </Suspense>
  )
}
