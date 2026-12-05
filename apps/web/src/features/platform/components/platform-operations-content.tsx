import { IconAlertTriangle, IconArrowRight, IconCircleCheck, IconActivity, IconRoute } from '@tabler/icons-react'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { Surface } from '@/components/ui/surface'
import { activeWorkflowRunsHref } from '@/shared/model/active-workflow-runs-href'
import { appsInProgressHref, appsNeedingAttentionHref } from '@/shared/model/applications/app-gallery-status'
import { inventoryLabels } from '@/shared/model/applications/inventory-labels'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { PlatformOperationItem, PlatformOperationsSnapshot } from '@/shared/contracts/platform-operations'

function ActivityRow({
  title,
  total,
  empty,
  href,
  linkLabel,
  items,
  icon: Icon
}: {
  title: string
  total?: number
  empty: string
  href: string
  linkLabel: string
  items?: PlatformOperationItem[]
  icon: typeof IconRoute
}) {
  return (
    <section
      aria-label={title}
      className='grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 px-5 py-4 sm:px-6'
    >
      <Icon
        aria-hidden
        className='mt-0.5 size-5 text-foreground-muted'
      />
      <div className='min-w-0'>
        <h3 className='font-medium'>{title}</h3>
        {total === undefined && <Skeleton className='mt-2 h-4 w-28' />}
        {total === 0 && <p className='mt-1 text-sm text-foreground-muted'>{empty}</p>}
        {total !== undefined && total > 0 && (
          <ResourceLink
            href={href}
            className='inline-flex min-h-11 items-center gap-1 text-sm'
          >
            {linkLabel}
            <IconArrowRight
              aria-hidden
              className='size-4'
            />
          </ResourceLink>
        )}
        {items?.length ? (
          <ul>
            {items.map(item => (
              <li
                key={item.id}
                className='flex min-w-0 flex-wrap items-baseline gap-x-2'
              >
                <ResourceLink
                  href={item.href}
                  className='inline-flex min-h-11 items-center text-sm wrap-anywhere'
                >
                  {item.name}
                </ResourceLink>
                <span className='text-xs text-foreground-muted'>{item.impact}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {total === undefined ? (
        <Skeleton className='h-6 w-6' />
      ) : (
        <span className='text-xl leading-6 font-medium tabular-nums'>{total}</span>
      )}
    </section>
  )
}

export const PlatformOperationsContent = ({
  snapshot,
  error = false,
  requestId
}: {
  snapshot: PlatformOperationsSnapshot | null
  error?: boolean
  requestId?: string
}) => {
  return (
    <Section
      surface='plain'
      title='Operations'
      contentClassName='gap-4'
      actions={
        snapshot?.workflowCatalogAvailable ? (
          <ResourceLink
            href='/automations'
            className='inline-flex min-h-11 items-center gap-1 text-sm'
          >
            All workflows{' '}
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
      {error ? (
        <Notice
          tone='warning'
          title={snapshot ? 'Operations could not be refreshed' : 'Operations unavailable'}
          description={
            snapshot
              ? 'Showing the last loaded snapshot. Refresh Overview to try again.'
              : 'Inventory health and workflow activity could not be loaded. Refresh Overview to try again.'
          }
        >
          {requestId ? <p className='text-xs [overflow-wrap:anywhere]'>Reference: {requestId}</p> : null}
        </Notice>
      ) : null}
      {snapshot || !error ? (
        <>
          <Surface
            level='panel'
            className='grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]'
          >
            <section
              aria-label={`${inventoryLabels.managed} needing attention`}
              className='flex min-w-0 flex-col items-start justify-center gap-3 p-5 sm:p-6'
            >
              {snapshot ? (
                <>
                  {snapshot.failedCount > 0 ? (
                    <IconAlertTriangle
                      aria-hidden
                      className='size-6 text-danger'
                    />
                  ) : (
                    <IconCircleCheck
                      aria-hidden
                      className='size-6 text-success'
                    />
                  )}
                  <h3 className='text-2xl font-medium tracking-tight sm:text-3xl'>
                    {snapshot.failedCount > 0 ? (
                      <>
                        <span className='tabular-nums'>{snapshot.failedCount}</span>{' '}
                        {snapshot.failedCount === 1
                          ? `${inventoryLabels.managedItem} needs`
                          : `${inventoryLabels.managed.toLowerCase()} need`}{' '}
                        attention
                      </>
                    ) : (
                      `No ${inventoryLabels.managed.toLowerCase()} need attention`
                    )}
                  </h3>
                  {snapshot.failedCount > 0 ? (
                    <ResourceLink
                      href={appsNeedingAttentionHref}
                      className='inline-flex min-h-11 items-center gap-2 text-sm font-medium'
                    >
                      View affected {inventoryLabels.managed.toLowerCase()}{' '}
                      <IconArrowRight
                        aria-hidden
                        className='size-4'
                      />
                    </ResourceLink>
                  ) : null}
                </>
              ) : (
                <div
                  role='status'
                  aria-label='Loading inventory health'
                  className='grid gap-3'
                >
                  <Skeleton className='size-6' />
                  <Skeleton className='h-8 w-48' />
                </div>
              )}
            </section>
            <div className='grid content-center'>
              <ActivityRow
                title='Inventory operations'
                icon={IconActivity}
                total={snapshot?.pendingCount}
                empty='No inventory operations in progress.'
                href={appsInProgressHref}
                linkLabel={`View ${inventoryLabels.managed.toLowerCase()} in progress`}
              />
              {snapshot?.activeRunCount !== null ? (
                <ActivityRow
                  title='Active workflow runs'
                  icon={IconRoute}
                  total={snapshot?.activeRunCount}
                  empty='No active workflow runs.'
                  href={activeWorkflowRunsHref}
                  linkLabel='View active runs'
                  items={snapshot?.activeRuns}
                />
              ) : null}
            </div>
          </Surface>
          {snapshot?.collectedAt ? (
            <p className='flex flex-wrap items-center gap-x-1 text-xs text-foreground-muted'>
              Snapshot taken{' '}
              <DateTimeValue
                value={snapshot.collectedAt}
                compact
                showSeconds
              />
            </p>
          ) : null}
        </>
      ) : null}
    </Section>
  )
}
