import type { ReactNode } from 'react'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from './page-load-failure'
import type { StateViewAction } from '@/shared/ui/state-view'

export const PlatformRouteUnavailable = ({
  title,
  leading,
  description,
  section,
  trail,
  backAction = { label: 'Go to overview', href: '/platform' },
  requestId,
  before,
  failureTitle = 'Unable to reach the runtime service',
  failureDescription = 'Try again in a moment. If the service stays offline, contact your administrator.'
}: {
  title: string
  leading?: ReactNode
  description: string
  section?: { label: string; href?: string }
  trail?: { label: string; href?: string }[]
  backAction?: StateViewAction | null
  requestId?: string
  /** Rendered above the failure, inside the page content. */
  before?: ReactNode
  failureTitle?: string
  failureDescription?: string
}) => (
  <StandardPage className='gap-2'>
    <PageHeader
      title={title}
      leading={leading}
      description={description}
      section={section}
      trail={trail}
    />
    <PageContent>
      {before}
      <PageLoadFailure
        requestId={requestId}
        title={failureTitle}
        description={failureDescription}
        backAction={backAction ?? undefined}
      />
    </PageContent>
  </StandardPage>
)
