import { getTranslations } from 'next-intl/server'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { RemoteDesktopSettingsPageClient } from './page-client'
import { getRemoteDesktopSettingsPageData } from './page-data.server'

export const RemoteDesktopSettingsPageEntry = async () => {
  const result = await getRemoteDesktopSettingsPageData()
  if (!result.ok) {
    const t = await getTranslations('platformRemoteDesktopSettings.page')
    return (
      <PageLoadFailure
        title={t('unavailableTitle')}
        description={t('unavailableDescription')}
        failure={result.failure}
      />
    )
  }
  return <RemoteDesktopSettingsPageClient initialSettings={result.data} />
}
