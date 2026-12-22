import { useTranslations } from 'next-intl'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import type { AppPath } from '@/shared/navigation/pages'

export const AutomationPageUnavailable = ({ page, requestId }: { page: AppPath; requestId?: string }) => {
  const t = useTranslations('automationWorkflows')
  return (
    <PlatformRouteUnavailable
      page={page}
      description={t('unavailable.description')}
      requestId={requestId}
      failureTitle={t('unavailable.failureTitle')}
      failureDescription={t('unavailable.failureDescription')}
    />
  )
}
