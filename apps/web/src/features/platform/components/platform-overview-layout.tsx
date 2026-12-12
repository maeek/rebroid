import type { ReactNode } from 'react'
import { IconArrowRight } from '@tabler/icons-react'
import { Section } from '@/components/ui/section'
import { cn } from '@/lib/utils'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { ResourceLink } from '@/shared/ui/resource-link'

/**
 * Overview as a briefing: a status line, the devices you use, then what happened (activity) beside
 * what is happening (workflow runs and capacity). Members without the platform panels see the devices alone.
 */
export const PlatformOverviewLayout = ({
  status,
  refresh,
  actions,
  devices,
  activity,
  runs,
  capacity
}: {
  status?: ReactNode
  /** Sits at the top right like every other page's refresh, so actions that load later never move it. */
  refresh?: ReactNode
  actions?: ReactNode
  devices?: ReactNode
  activity?: ReactNode
  runs?: ReactNode
  capacity?: ReactNode
}) => {
  const side = runs || capacity
  return (
    <StandardPage className='gap-3 [&_:focus-visible]:outline-2 [&_:focus-visible]:-outline-offset-2 [&_:focus-visible]:outline-solid [&_:focus-visible]:outline-ring'>
      <PageHeader
        title='Overview'
        subtitle={status}
        breadcrumbRefresh={refresh}
        actions={actions}
      />
      <PageContent className='gap-8'>
        {devices}
        {activity || side ? (
          // Columns follow the content width, not the window, since the side panels take space too.
          <div className='@container/briefing min-w-0'>
            <div
              className={cn(
                'grid min-w-0 items-start gap-4',
                activity && side && '@3xl/briefing:grid-cols-[minmax(0,3fr)_minmax(17rem,2fr)]',
                side && !activity && '@3xl/briefing:grid-cols-2'
              )}
            >
              {activity}
              {side ? (
                <div className='grid min-w-0 gap-4'>
                  {runs}
                  {capacity ? (
                    <Section
                      surface='panel'
                      title='Capacity'
                      className='min-w-0'
                      contentClassName='gap-4'
                      actions={
                        <ResourceLink
                          href='/runtime/docker'
                          className='-my-2.5 inline-flex min-h-11 items-center gap-1 text-sm'
                        >
                          Diagnostics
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
              ) : null}
            </div>
          </div>
        ) : null}
      </PageContent>
    </StandardPage>
  )
}
