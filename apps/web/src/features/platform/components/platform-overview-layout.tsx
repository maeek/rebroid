import type { ReactNode } from 'react'
import { IconArrowUpRight } from '@tabler/icons-react'
import { Section } from '@/components/ui/section'
import { PageHeader } from '@/shared/ui/page/page-header'
import { StandardPage } from '@/shared/ui/page/page-layout'
import { ResourceLink } from '@/shared/ui/resource-link'

export const PlatformOverviewLayout = ({
  shortcuts,
  actions,
  operations,
  capacity,
  recentApps
}: {
  shortcuts?: ReactNode
  actions?: ReactNode
  operations?: ReactNode
  capacity?: ReactNode
  recentApps?: ReactNode
}) => (
  <StandardPage className='gap-2'>
    <PageHeader
      title='Overview'
      description={operations ? 'App failures, active operations, and platform capacity.' : undefined}
      actions={actions}
    />
    <section className='flex w-full flex-col gap-6 px-6 pb-4 max-sm:px-4'>
      {shortcuts}
      {recentApps}
      {operations}
      {capacity ? (
        <Section
          surface='plain'
          title='Capacity'
          headingSpacing='compact'
          contentClassName='gap-4'
          actions={
            <ResourceLink
              href='/runtime/docker'
              className='inline-flex items-center gap-1 whitespace-nowrap text-sm font-medium'
            >
              Infrastructure diagnostics
              <IconArrowUpRight
                className='size-4'
                aria-hidden='true'
              />
            </ResourceLink>
          }
          titleClassName='flex-wrap'
        >
          {capacity}
        </Section>
      ) : null}
    </section>
  </StandardPage>
)
