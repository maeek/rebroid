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
}) => (
  <PlatformRouteUnavailable
    section={{ label: 'Automations' }}
    trail={workflow ? [{ label: 'Workflows', href: '/automations' }] : undefined}
    title={title}
    description='Automation data is temporarily unavailable.'
    before={triggerType && <TriggerTypeNavigation page={triggerType} />}
    requestId={requestId}
    failureTitle='Automation service unavailable'
    failureDescription='The page could not load automation data from the orchestrator.'
  />
)
