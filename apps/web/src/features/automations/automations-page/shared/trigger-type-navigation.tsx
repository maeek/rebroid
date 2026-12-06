import { IconCalendarTime, IconWebhook } from '@tabler/icons-react'
import { ResourceNavigation } from '@/shared/ui/resource-navigation'

export function TriggerTypeNavigation({ page }: { page: 'schedules' | 'webhooks' }) {
  return (
    <ResourceNavigation
      label='Trigger type'
      preserveScroll
      items={[
        {
          id: 'schedules',
          label: 'Schedules',
          icon: <IconCalendarTime className='size-4' />,
          href: '/automations/triggers',
          current: page === 'schedules'
        },
        {
          id: 'webhooks',
          label: 'Incoming webhooks',
          icon: <IconWebhook className='size-4' />,
          href: '/automations/webhooks',
          current: page === 'webhooks'
        }
      ]}
    />
  )
}
