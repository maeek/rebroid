import type { ReactNode } from 'react'
import { IconArrowRight } from '@tabler/icons-react'
import { Section } from '@/components/ui/section'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { ResourceLink } from '@/shared/ui/resource-link'

export const PlatformOverviewLayout = ({
  actions,
  creationActions,
  operations,
  capacity,
  recentApps
}: {
  actions?: ReactNode
  creationActions?: ReactNode
  operations?: ReactNode
  capacity?: ReactNode
  recentApps?: ReactNode
}) => (
  <StandardPage className='gap-3 [&_:focus-visible]:outline-2 [&_:focus-visible]:-outline-offset-2 [&_:focus-visible]:outline-solid [&_:focus-visible]:outline-ring'>
    <PageHeader
      title='Overview'
      actions={actions}
      secondaryActions={creationActions}
    />
    <PageContent className='gap-8'>
      {operations}
      <div
        className={
          capacity ? 'grid min-w-0 items-start gap-8 xl:grid-cols-[minmax(0,1.8fr)_minmax(18rem,1fr)]' : 'min-w-0'
        }
      >
        <div className='min-w-0'>{recentApps}</div>
        {capacity ? (
          <Section
            surface='panel'
            title='Capacity'
            className='min-w-0'
            contentClassName='gap-4'
            actions={
              <ResourceLink
                href='/runtime/docker'
                className='inline-flex min-h-11 items-center gap-1 text-sm'
              >
                Diagnostics{' '}
                <IconArrowRight
                  aria-hidden
                  className='size-4'
                />
              </ResourceLink>
            }
            titleClassName='items-center'
            headingSpacing='compact'
          >
            {capacity}
          </Section>
        ) : null}
      </div>
    </PageContent>
  </StandardPage>
)
