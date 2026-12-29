import { getTranslations } from 'next-intl/server'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { StoragePageClient } from './page-client'
import { getStoragePageData } from './page-data.server'

export default async function StoragePageEntry() {
  const result = await getStoragePageData()
  if (!result.ok) {
    const t = await getTranslations('platformStorage.page')
    return (
      <PageLoadFailure
        title={t('unavailableTitle')}
        description={t('unavailableDescription')}
        requestId={result.failure.requestId}
        retry
      />
    )
  }
  return <StoragePageClient initialState={result.data} />
}
