import { getTranslations } from 'next-intl/server'
import { streamed } from '@/server/streamed'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { BackupsPage } from '../../backups-page'
import { loadHostKinds, loadPlatformBackupsPageData } from './page-data.server'

export async function PlatformBackupsPageEntry() {
  const [result, hostKinds] = await Promise.all([loadPlatformBackupsPageData(), streamed(loadHostKinds())])

  if (!result.ok) {
    const t = await getTranslations('settingsBackups.page')
    return (
      <PlatformRouteUnavailable
        page='/admin/system/backups'
        requestId={result.requestId}
        description={t('unavailableDescription')}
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
