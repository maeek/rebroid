import { getTranslations } from 'next-intl/server'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { BackupsPage } from '../../backups-page'
import { loadHostKinds, loadPlatformBackupsPageData } from './page-data.server'

export async function PlatformBackupsPageEntry() {
  const [result, hostKinds] = await Promise.all([loadPlatformBackupsPageData(), loadHostKinds()])

  if (!result.ok) {
    const t = await getTranslations('settingsBackups.page')
    return (
      <PlatformRouteUnavailable
        requestId={result.requestId}
        title={t('title')}
        description={t('unavailableDescription')}
        section={{ label: t('section') }}
      />
    )
  }

  return (
    <BackupsPage
      files={result.data.files}
      jobs={result.data.jobs}
      restoreResult={result.data.restoreResult}
      hostKinds={hostKinds}
    />
  )
}
