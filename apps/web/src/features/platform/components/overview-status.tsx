import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Skeleton } from '@/components/ui/skeleton'
import { StatusDot } from '@/components/ui/status-dot'
import {
  overviewAlertsId,
  type OverviewAlertSummary
} from '@/features/platform/pages/platform-overview/ui/overview-alerts'
import { useFormatters } from '@/lib/use-formatters'
import { cn } from '@/lib/utils'
import { appsInProgressHref, appsNeedingAttentionHref } from '@/shared/model/applications/app-gallery-status'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { PlatformOperationsSnapshot } from '@/shared/contracts/platform-operations'
import type { RecentApp } from '@/shared/contracts/recent-app'

const toneText = { danger: 'text-danger', warning: 'text-warning' } as const

/**
 * One line under the Overview title: whether anything needs attention, how many devices run, and when it was checked.
 * Administrators see the whole platform; everyone else sees the devices they opened recently.
 */
export const OverviewStatus = ({
  administrator,
  snapshot,
  alerts,
  apps,
  updatedAt,
  loading = false,
  error = false
}: {
  administrator: boolean
  snapshot?: PlatformOperationsSnapshot | null
  /** Platform alerts below the title; "All clear" only holds when there are none. */
  alerts?: OverviewAlertSummary | null
  apps?: RecentApp[]
  updatedAt?: number
  loading?: boolean
  error?: boolean
}) => {
  const t = useTranslations('platform.overview.status')
  const format = useFormatters()
  if (error && administrator && !snapshot) {
    return (
      <span className='flex min-w-0 flex-wrap items-center gap-2 text-sm text-foreground-muted'>
        <StatusDot tone='warning' />
        {t('unavailable')}
      </span>
    )
  }
  if (loading || (administrator ? !snapshot : !apps)) {
    return (
      <span
        role='status'
        aria-label={t('loading')}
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
          {t('needAttention', { count: snapshot.failedCount })}
        </ResourceLink>
      )
    } else if (alerts?.issues) {
      tone = alerts.tone ?? 'warning'
      parts.push(
        <a
          key='alerts'
          href={`#${overviewAlertsId}`}
          className={cn('font-medium underline-offset-4 hover:underline', toneText[tone])}
        >
          {t('alerts', { count: alerts.issues })}
        </a>
      )
    } else {
      parts.push(<span key='clear'>{t('allClear')}</span>)
    }
    if (snapshot.pendingCount > 0) {
      if (tone === 'success') tone = 'warning'
      parts.push(
        <ResourceLink
          key='pending'
          href={appsInProgressHref}
        >
          {t('inProgress', { count: format.number(snapshot.pendingCount) })}
        </ResourceLink>
      )
    }
    if (snapshot.deviceCount > 0) {
      parts.push(
        <span key='running'>
          {t('running', { running: format.number(snapshot.runningCount), count: snapshot.deviceCount })}
        </span>
      )
    }
  } else if (apps?.length) {
    const running = apps.filter(app => app.status === 'running').length
    parts.push(<span key='running'>{t('runningNow', { count: running })}</span>)
  }
  if (error) {
    parts.push(
      <span
        key='stale'
        className='text-warning'
      >
        {t('couldNotRefresh')}
      </span>
    )
  } else if (updatedAt) {
    parts.push(
      <span key='updated'>
        {t.rich('updated', {
          stamp: chunks => <time dateTime={new Date(updatedAt).toISOString()}>{chunks}</time>,
          time: format.clockTime(updatedAt)
        })}
      </span>
    )
  }
  const dot = snapshot ? (
    <StatusDot
      tone={tone}
      className='mr-2'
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
