import { getTranslations } from 'next-intl/server'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { UpdatesPageClient } from './page-client'
import { getUpdatesPageData } from './page-data.server'

export default async function UpdatesPageEntry() {
  const result = await getUpdatesPageData()
  if (!result.ok) {
    const t = await getTranslations('platformUpdates.page')
    return (
      <PageLoadFailure
        title={t('unavailableTitle')}
        description={t('unavailableDescription')}
        failure={result.failure}
      />
    )
  }
  return <UpdatesPageClient initialStatus={result.data} />
}
