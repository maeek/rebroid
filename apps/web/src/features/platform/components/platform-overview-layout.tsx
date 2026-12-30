import type { ReactNode } from 'react'
import { IconArrowRight } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { cn } from '@/lib/utils'
import { pagePath } from '@/shared/navigation/path'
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
  notice,
  alerts,
  devices,
  activity,
  runs,
  capacity,
  diagnostics = true
}: {
  status?: ReactNode
  /** Sits at the top right, beside the title, like every other page's refresh. */
  refresh?: ReactNode
  /** Says which parts could not be refreshed. */
  notice?: ReactNode
  /** What an administrator should know right away; renders nothing while all is well. */
  alerts?: ReactNode
  devices?: ReactNode
  activity?: ReactNode
  runs?: ReactNode
  capacity?: ReactNode
  /** Links Capacity to the Docker page, which exists only while Docker is on. */
  diagnostics?: boolean
}) => {
  const t = useTranslations('platform.overview')
  const tPages = useTranslations('shell.navigation.pages')
  const side = runs || capacity
  return (
    <StandardPage className='gap-3 [&_:focus-visible]:outline-2 [&_:focus-visible]:-outline-offset-2 [&_:focus-visible]:outline-solid [&_:focus-visible]:outline-ring'>
      {/* The top of the console: naming no page leaves out the breadcrumbs, so the title takes their row. */}
      <PageHeader
        title={tPages('administration')}
        subtitle={status}
        actions={refresh}
      />
      <PageContent className='gap-8'>
        {notice}
        {alerts}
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
                      title={t('capacity.title')}
                      className='min-w-0'
                      contentClassName='gap-4'
                      actions={
                        diagnostics ? (
                          <ResourceLink
                            href={pagePath('/admin/docker')}
                            className='-my-2.5 inline-flex min-h-11 items-center gap-1 text-sm'
                          >
                            {t('capacity.diagnostics')}
                            <IconArrowRight
                              aria-hidden
                              className='size-4'
                            />
                          </ResourceLink>
                        ) : undefined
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
