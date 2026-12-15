import { useTranslations } from 'next-intl'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { TriggerTypeNavigation } from './trigger-type-navigation'

export const AutomationPageUnavailable = ({
  title,
  workflow = false,
  triggerType,
  requestId
}: {
  title: string
  workflow?: boolean
  triggerType?: 'schedules' | 'webhooks'
  requestId?: string
}) => {
  const t = useTranslations('automationWorkflows')
  return (
    <PlatformRouteUnavailable
      section={{ label: t('section') }}
      trail={workflow ? [{ label: t('list.title'), href: '/automations' }] : undefined}
      title={title}
      description={t('unavailable.description')}
      before={triggerType && <TriggerTypeNavigation page={triggerType} />}
      requestId={requestId}
      failureTitle={t('unavailable.failureTitle')}
      failureDescription={t('unavailable.failureDescription')}
    />
  )
}
