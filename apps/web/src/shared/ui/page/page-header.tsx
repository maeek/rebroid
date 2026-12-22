import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Visible } from '@/components/ui/visible'
import { cn } from '@/lib/utils'
import { appPage, isResourcePage, type AppPath } from '@/shared/navigation/pages'
import { PageBreadcrumbRow, PageBreadcrumbs } from '@/shared/ui/page/page-breadcrumbs'
import { PageHeadingRow } from '@/shared/ui/page/page-heading-row'
import { PageTrail } from '@/shared/ui/page/page-trail'
import { WorkspaceSearchSlot } from '@/shared/ui/workspace-search/header-slot'
import styles from './page-toolbar.module.css'

export const compactPageActionClassName = styles.compactPageAction

/** A console page is named by the navigation registry; a title is for naming the resource it shows. */
export type RegisteredPage = {
  page: AppPath
  title?: ReactNode
  /** The resource's name in the trail, where the title is not that name as text. */
  resource?: ReactNode
  /** The name of the resource above that one, where the address names two. */
  parentResource?: ReactNode
  /** One more crumb, for a view of the page that has no address of its own. */
  detail?: ReactNode
}
export type UnregisteredPage = {
  page?: undefined
  title: ReactNode
  resource?: undefined
  parentResource?: undefined
  detail?: undefined
}

type PageHeaderProps = {
  secondaryActions?: ReactNode
  actions?: ReactNode
  breadcrumbTools?: ReactNode
  breadcrumbRefresh?: ReactNode
  className?: string
  description?: ReactNode
  desktopOnlyBreadcrumbRow?: boolean
  leading?: ReactNode
  subtitle?: ReactNode
  titleBadge?: ReactNode
  badges?: ReactNode
  meta?: ReactNode
}

const toolbarRowMode = (showBreadcrumbRow: boolean, desktopOnly: boolean) => {
  if (!showBreadcrumbRow) return undefined
  return desktopOnly ? 'desktop' : 'always'
}

export const PageHeader = ({
  actions,
  secondaryActions,
  breadcrumbTools,
  breadcrumbRefresh,
  className,
  description,
  desktopOnlyBreadcrumbRow = false,
  leading,
  subtitle,
  page,
  title: givenTitle,
  resource,
  parentResource,
  detail,
  titleBadge,
  badges,
  meta,
  compact,
  inlineActions = false
}: PageHeaderProps & (RegisteredPage | UnregisteredPage) & { compact?: boolean; inlineActions?: boolean }) => {
  const t = useTranslations('shell.navigation.pages')
  const pageName = page && t(appPage(page).title)
  const title = givenTitle ?? pageName
  const resourceName = resource ?? (typeof title === 'string' ? title : undefined)
  const currentLabel = detail ?? (page && !isResourcePage(page) ? pageName : (resourceName ?? pageName))
  const showBreadcrumbs = Boolean(page || compact || breadcrumbTools)
  const showBreadcrumbRow = showBreadcrumbs || Boolean(breadcrumbRefresh)
  const showCompactTitle =
    compact ??
    (showBreadcrumbs &&
      !desktopOnlyBreadcrumbRow &&
      typeof title === 'string' &&
      title === currentLabel &&
      !leading &&
      !titleBadge &&
      !badges &&
      !meta &&
      !subtitle)
  const alignBadgesWithLeading = Boolean(leading && badges)
  const heading = (
    <h1
      aria-label={
        showCompactTitle && typeof title !== 'string' && typeof currentLabel === 'string' ? currentLabel : undefined
      }
      className='flex min-w-0 items-center gap-2.5 text-3xl font-medium max-sm:text-2xl'
    >
      {alignBadgesWithLeading ? null : leading}
      <span className='min-w-0 [overflow-wrap:anywhere]'>{title}</span>
    </h1>
  )
  const headingWithBadge = titleBadge ? (
    <div className='flex min-w-0 items-center gap-2.5'>
      {heading}
      <div className='relative top-0.5 flex shrink-0'>{titleBadge}</div>
    </div>
  ) : (
    heading
  )

  const headingContent = alignBadgesWithLeading ? (
    <div className='flex min-w-0 items-center gap-3'>
      {leading}
      <div className='grid min-w-0 gap-1'>
        {headingWithBadge}
        <div
          className={cn(
            'flex flex-wrap items-center gap-2 text-xs text-foreground-muted',
            showCompactTitle && 'max-sm:hidden'
          )}
        >
          {badges}
        </div>
      </div>
    </div>
  ) : (
    headingWithBadge
  )

  return (
    <header
      data-toolbar-row={toolbarRowMode(showBreadcrumbRow, desktopOnlyBreadcrumbRow)}
      className={cn(
        'shrink-0 px-(--page-inline-gutter) pt-(--page-header-top-inset) pb-4',
        showCompactTitle && styles.compactHeader,
        inlineActions && styles.inlineHeaderActions,
        className
      )}
    >
      <div
        className={cn(
          'grid grid-cols-[minmax(0,1fr)] gap-3',
          styles.headerLayout,
          secondaryActions && '@container/heading'
        )}
      >
        {showBreadcrumbRow ? (
          <PageBreadcrumbRow
            className={cn(
              desktopOnlyBreadcrumbRow && 'max-lg:hidden',
              styles.breadcrumbRow,
              breadcrumbTools && styles.listBreadcrumbRow
            )}
          >
            {showBreadcrumbs && page ? (
              <PageTrail
                className='min-w-0 flex-1'
                page={page}
                resource={resourceName}
                parentResource={parentResource}
                detail={detail}
              />
            ) : null}
            {showBreadcrumbs && !page ? (
              <PageBreadcrumbs
                className='min-w-0 flex-1'
                items={[{ label: title }]}
              />
            ) : null}
            {breadcrumbTools}
            {breadcrumbRefresh ? (
              <div
                className={cn(
                  'ml-auto flex min-h-(--page-header-control-size) shrink-0 items-center',
                  styles.breadcrumbRefresh
                )}
              >
                {breadcrumbRefresh}
              </div>
            ) : null}
          </PageBreadcrumbRow>
        ) : null}
        <div
          className={cn(
            'grid grid-cols-[minmax(0,1fr)] gap-2',
            showBreadcrumbRow && (desktopOnlyBreadcrumbRow ? 'lg:pt-4' : 'sm:pt-4'),
            styles.headerDetails
          )}
        >
          <PageHeadingRow
            secondaryActions={secondaryActions}
            actions={
              !showBreadcrumbRow || desktopOnlyBreadcrumbRow ? (
                <>
                  {actions}
                  <WorkspaceSearchSlot className={desktopOnlyBreadcrumbRow ? 'shrink-0 lg:hidden' : 'shrink-0'} />
                </>
              ) : (
                actions
              )
            }
          >
            {subtitle ? (
              <div className={cn('grid min-w-0', styles.headingStack)}>
                <div
                  className={cn(
                    'flex min-h-(--page-header-control-size) min-w-0 items-center',
                    styles.headingWithSubtitle
                  )}
                >
                  {headingContent}
                </div>
                <div className={cn('text-sm text-foreground-muted', styles.headingSubtitle)}>{subtitle}</div>
              </div>
            ) : (
              headingContent
            )}
          </PageHeadingRow>
          <Visible when={(!alignBadgesWithLeading && badges) || meta || (showCompactTitle && badges)}>
            <div
              className={cn(
                'flex min-w-0 flex-wrap items-center gap-2 text-xs text-foreground-muted',
                styles.headerMeta,
                alignBadgesWithLeading && !meta && 'sm:hidden'
              )}
            >
              {!alignBadgesWithLeading && badges}
              {alignBadgesWithLeading && showCompactTitle && <span className='sm:hidden'>{badges}</span>}
              {meta}
            </div>
          </Visible>
          <Visible when={description}>
            <p className={cn('max-w-3xl text-sm text-foreground-muted touch:text-base/6', styles.headerDescription)}>
              {description}
            </p>
          </Visible>
        </div>
      </div>
    </header>
  )
}

export const CompactPageHeader = (
  props: Omit<PageHeaderProps, 'desktopOnlyBreadcrumbRow' | 'titleBadge'> &
    RegisteredPage & {
      inlineActions?: boolean
    }
) => (
  <PageHeader
    {...props}
    compact
  />
)
