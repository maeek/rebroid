import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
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
  breadcrumbLabel,
  backAction = 'home',
  requestId,
  before,
  failureTitle,
  failureDescription
}: {
  title: string
  leading?: ReactNode
  description: string
  section?: { label: string; href?: string }
  trail?: { label: string; href?: string }[]
  /** The page's crumb when it is shorter than its title. */
  breadcrumbLabel?: string
  /** The way back; null for none. */
  backAction?: StateViewAction | 'home' | null
  requestId?: string
  /** Rendered above the failure, inside the page content. */
  before?: ReactNode
  failureTitle?: string
  failureDescription?: string
}) => {
  const t = useTranslations('sharedUi.platformUnavailable')
  return (
    <StandardPage className='gap-2'>
      <PageHeader
        title={title}
        leading={leading}
        description={description}
        section={section}
        trail={trail}
        breadcrumbLabel={breadcrumbLabel}
      />
      <PageContent>
        {before}
        <PageLoadFailure
          requestId={requestId}
          title={failureTitle ?? t('title')}
          description={failureDescription ?? t('description')}
          backAction={backAction ?? undefined}
        />
      </PageContent>
    </StandardPage>
  )
}
