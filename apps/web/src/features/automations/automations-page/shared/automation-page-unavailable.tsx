import { PageHeader } from '@/shared/ui/page/page-header'
import { StandardPage, PageContent } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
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
  <StandardPage className='gap-2'>
    <PageHeader
      section={{ label: 'Automations' }}
      trail={workflow ? [{ label: 'Workflows', href: '/automations' }] : undefined}
      title={title}
      description='Automation data is temporarily unavailable.'
    />
    <PageContent>
      {triggerType && <TriggerTypeNavigation page={triggerType} />}
      <PageLoadFailure
        requestId={requestId}
        title='Automation service unavailable'
        description='The page could not load automation data from the orchestrator.'
        backAction={{ label: 'Go to overview', href: '/platform' }}
      />
    </PageContent>
  </StandardPage>
)
