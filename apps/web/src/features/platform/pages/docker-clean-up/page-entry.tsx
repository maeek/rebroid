import { getTranslations } from 'next-intl/server'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { DockerCleanUpPageClient } from './page-client'
import { getDockerCleanUpPageData } from './page-data.server'

export default async function DockerCleanUpPageEntry() {
  const result = await getDockerCleanUpPageData()
  if (!result.ok) {
    const t = await getTranslations('platformCleanUp.page')
    return (
      <PageLoadFailure
        title={t('unavailableTitle')}
        description={t('unavailableDescription')}
        failure={result.failure}
      />
    )
  }
  return (
    <DockerCleanUpPageClient
      initialSettings={result.data.settings}
      hosts={result.data.hosts}
    />
  )
}
