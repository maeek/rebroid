import { useTranslations } from 'next-intl'
import { pagePath } from '@/shared/navigation/path'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { PlatformRuntimePageLayout } from './platform-runtime-page-layout'

export const PlatformRuntimeUnavailable = () => {
  const t = useTranslations('settingsOrchestrator.runtime.unavailable')
  return (
    <PlatformRuntimePageLayout>
      <PageLoadFailure
        title={t('title')}
        description={t('description')}
        backAction={{ label: t('back'), href: pagePath('/admin') }}
      />
    </PlatformRuntimePageLayout>
  )
}
