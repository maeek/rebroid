import type { ReactNode } from 'react'
import { Visible } from '@/components/ui/visible'
import { cn } from '@/lib/utils'
import { PageBreadcrumbRow, PageBreadcrumbs, type PageBreadcrumbItem } from '@/shared/ui/page/page-breadcrumbs'
import { PageHeadingRow } from '@/shared/ui/page/page-heading-row'
import { WorkspaceSearchSlot } from '@/shared/ui/workspace-search/header-slot'
import styles from './page-toolbar.module.css'

export const compactPageActionClassName = styles.compactPageAction

type PageHeaderProps = {
  secondaryActions?: ReactNode
  actions?: ReactNode
  breadcrumbTools?: ReactNode
  breadcrumbRefresh?: ReactNode
  breadcrumbLabel?: ReactNode
  className?: string
  description?: ReactNode
  desktopOnlyBreadcrumbRow?: boolean
  leading?: ReactNode
  section?: PageBreadcrumbItem
  subtitle?: ReactNode
  title: ReactNode
  titleBadge?: ReactNode
  trail?: PageBreadcrumbItem[]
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
  breadcrumbLabel,
  className,
  description,
  desktopOnlyBreadcrumbRow = false,
  leading,
  section,
  subtitle,
  title,
  titleBadge,
  trail = [],
  badges,
  meta,
  compact,
  inlineActions = false
}: PageHeaderProps & { compact?: boolean; inlineActions?: boolean }) => {
  const currentLabel = breadcrumbLabel ?? title
  const lastItem = trail.at(-1) ?? section
  const currentAlreadyPresent =
    typeof lastItem?.label === 'string' && typeof currentLabel === 'string' && lastItem.label === currentLabel
  const breadcrumbTrail = [...(section ? [section] : []), ...trail]
  const showBreadcrumbs = breadcrumbTrail.length > 0 || Boolean(breadcrumbTools)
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
  const breadcrumbs = currentAlreadyPresent
    ? [...breadcrumbTrail.slice(0, -1), { label: currentLabel }]
    : [...breadcrumbTrail, { label: currentLabel }]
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
            {showBreadcrumbs ? (
              <PageBreadcrumbs
                className='min-w-0 flex-1'
                items={breadcrumbs}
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
  props: Omit<PageHeaderProps, 'desktopOnlyBreadcrumbRow' | 'titleBadge'> & {
    section: PageBreadcrumbItem
    inlineActions?: boolean
  }
) => (
  <PageHeader
    {...props}
    compact
  />
)
