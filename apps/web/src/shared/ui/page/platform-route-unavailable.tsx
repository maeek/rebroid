import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { PageHeader, type RegisteredPage, type UnregisteredPage } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from './page-load-failure'
import type { StateViewAction } from '@/shared/ui/state-view'

export const PlatformRouteUnavailable = ({
  leading,
  description,
  backAction = 'home',
  requestId,
  engineUnavailable = false,
  before,
  failureTitle,
  failureDescription,
  ...page
}: {
  leading?: ReactNode
  description: string
  /** The way back; null for none. */
  backAction?: StateViewAction | 'home' | null
  requestId?: string
  /** Names the container engine as what did not answer, instead of the orchestrator. */
  engineUnavailable?: boolean
  /** Rendered above the failure, inside the page content. */
  before?: ReactNode
  failureTitle?: string
  failureDescription?: string
} & (RegisteredPage | UnregisteredPage)) => {
  const t = useTranslations('sharedUi.platformUnavailable')
  return (
    <StandardPage className='gap-2'>
      <PageHeader
        {...page}
        leading={leading}
        description={description}
      />
      <PageContent>
        {before}
        <PageLoadFailure
          requestId={requestId}
          title={failureTitle ?? t(engineUnavailable ? 'engineTitle' : 'title')}
          description={failureDescription ?? t(engineUnavailable ? 'engineDescription' : 'description')}
          backAction={backAction ?? undefined}
        />
      </PageContent>
    </StandardPage>
  )
}
