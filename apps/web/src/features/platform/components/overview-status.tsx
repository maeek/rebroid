import type { ReactNode } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { appsInProgressHref, appsNeedingAttentionHref } from '@/shared/model/applications/app-gallery-status'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { PlatformOperationsSnapshot } from '@/shared/contracts/platform-operations'
import type { RecentApp } from '@/shared/contracts/recent-app'

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

/**
 * One line under the Overview title: whether anything needs attention, how many devices run, and when it was checked.
 * Administrators see the whole platform; everyone else sees the devices they opened recently.
 */
export const OverviewStatus = ({
  administrator,
  snapshot,
  apps,
  updatedAt,
  loading = false,
  error = false
}: {
  administrator: boolean
  snapshot?: PlatformOperationsSnapshot | null
  apps?: RecentApp[]
  updatedAt?: number
  loading?: boolean
  error?: boolean
}) => {
  if (error && administrator && !snapshot) {
    return (
      <span className='flex min-w-0 flex-wrap items-center gap-2 text-sm text-foreground-muted'>
        <span
          aria-hidden
          className='size-2 shrink-0 rounded-full bg-warning'
        />
        Status unavailable · Refresh Overview to try again
      </span>
    )
  }
  if (loading || (administrator ? !snapshot : !apps)) {
    return (
      <span
        role='status'
        aria-label='Loading status'
        className='flex h-5 items-center'
      >
        <Skeleton className='h-3.5 w-64 max-w-full' />
      </span>
    )
  }
  const parts: ReactNode[] = []
  let tone: 'success' | 'warning' | 'danger' = 'success'
  if (snapshot) {
    if (snapshot.failedCount > 0) {
      tone = 'danger'
      parts.push(
        <ResourceLink
          key='failed'
          href={appsNeedingAttentionHref}
          className='font-medium text-danger'
        >
          {plural(snapshot.failedCount, 'device needs', 'devices need')} attention
        </ResourceLink>
      )
    } else {
      parts.push(<span key='clear'>All clear</span>)
    }
    if (snapshot.pendingCount > 0) {
      if (tone === 'success') tone = 'warning'
      parts.push(
        <ResourceLink
          key='pending'
          href={appsInProgressHref}
        >
          {snapshot.pendingCount} in progress
        </ResourceLink>
      )
    }
    if (snapshot.deviceCount > 0) {
      parts.push(
        <span key='running'>
          {snapshot.runningCount} of {plural(snapshot.deviceCount, 'virtual device', 'virtual devices')} running
        </span>
      )
    }
  } else if (apps?.length) {
    const running = apps.filter(app => app.status === 'running').length
    parts.push(<span key='running'>{running > 0 ? `${running} running now` : 'Nothing running'}</span>)
  }
  if (error) {
    parts.push(
      <span
        key='stale'
        className='text-warning'
      >
        Couldn’t refresh
      </span>
    )
  } else if (updatedAt) {
    parts.push(
      <span key='updated'>
        Updated <time dateTime={new Date(updatedAt).toISOString()}>{timeFormat.format(updatedAt)}</time>
      </span>
    )
  }
  const dot = snapshot ? (
    <span
      aria-hidden
      className={cn(
        'mr-2 size-2 shrink-0 rounded-full',
        tone === 'success' && 'bg-success',
        tone === 'warning' && 'bg-warning',
        tone === 'danger' && 'bg-danger'
      )}
    />
  ) : null
  // Each part carries its separator in a strip that sits outside the clipped box at the start of a line,
  // so a wrapped line never begins with a stray dot.
  return (
    <span className='block min-w-0 overflow-hidden text-sm text-foreground-muted'>
      <span className='-ml-4 flex flex-wrap items-center gap-y-0.5'>
        {parts.map((part, index) => (
          <span
            key={index}
            className="relative inline-flex items-center pl-4 whitespace-nowrap before:absolute before:left-1.5 before:content-['·']"
          >
            {index === 0 ? dot : null}
            {part}
          </span>
        ))}
      </span>
    </span>
  )
}
