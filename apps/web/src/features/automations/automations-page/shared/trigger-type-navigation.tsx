import { IconCalendarTime, IconWebhook } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { ResourceNavigation } from '@/shared/ui/resource-navigation'

export function TriggerTypeNavigation({ page }: { page: 'schedules' | 'webhooks' }) {
  const t = useTranslations('automationWorkflows.triggerTypes')
  return (
    <ResourceNavigation
      label={t('label')}
      preserveScroll
      items={[
        {
          id: 'schedules',
          label: t('schedules'),
          icon: <IconCalendarTime className='size-4' />,
          href: '/automations/triggers',
          current: page === 'schedules'
        },
        {
          id: 'webhooks',
          label: t('webhooks'),
          icon: <IconWebhook className='size-4' />,
          href: '/automations/webhooks',
          current: page === 'webhooks'
        }
      ]}
    />
  )
}
