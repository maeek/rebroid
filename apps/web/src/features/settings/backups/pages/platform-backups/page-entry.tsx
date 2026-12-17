import { getTranslations } from 'next-intl/server'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { BackupsPage } from '../../backups-page'
import { loadPlatformBackupsPageData, loadRemoteHostExists } from './page-data.server'

export async function PlatformBackupsPageEntry() {
  const [result, remoteHostExists] = await Promise.all([loadPlatformBackupsPageData(), loadRemoteHostExists()])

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
      remoteHostExists={remoteHostExists}
    />
  )
}
