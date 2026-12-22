'use client'

import {
  IconActivity,
  IconAdjustments,
  IconAlertTriangle,
  IconArrowRight,
  IconCopy,
  IconPackage,
  IconPlayerPlay,
  IconPlayerStop,
  IconPlus,
  IconSchema,
  IconTrash,
  IconUsers
} from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useFormatter, useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { getBff } from '@/lib/http/bff'
import { useFormatters } from '@/lib/use-formatters'
import { cn } from '@/lib/utils'
import { pagePath } from '@/shared/navigation/path'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { PlatformActivityItem } from '@/shared/contracts/platform-operations'

export const platformActivityQueryKey = ['platform', 'activity'] as const
const auditLogHref = pagePath('/admin/security/audit-log')

export const usePlatformActivity = (enabled: boolean) =>
  useQuery({
    queryKey: platformActivityQueryKey,
    queryFn: ({ signal }) => getBff<PlatformActivityItem[]>('/api/bff/platform/activity', signal),
    enabled,
    refetchInterval: 30_000
  })

const activityIcon = (item: PlatformActivityItem) => {
  if (item.outcome === 'failure') return { Icon: IconAlertTriangle, className: 'text-danger' }
  const verb = item.action.split('.').at(-1)
  if (verb === 'start') return { Icon: IconPlayerPlay, className: 'text-success' }
  if (verb === 'stop') return { Icon: IconPlayerStop, className: 'text-foreground-muted' }
  if (verb === 'delete' || verb === 'remove') return { Icon: IconTrash, className: 'text-foreground-muted' }
  if (verb === 'clone') return { Icon: IconCopy, className: 'text-info' }
  if (verb === 'create') return { Icon: IconPlus, className: 'text-info' }
  if (item.action.startsWith('automation')) return { Icon: IconSchema, className: 'text-info' }
  if (item.category === 'apk') return { Icon: IconPackage, className: 'text-info' }
  if (item.category === 'user' || item.category === 'group') return { Icon: IconUsers, className: 'text-info' }
  if (item.category === 'settings') return { Icon: IconAdjustments, className: 'text-foreground-muted' }
  return { Icon: IconActivity, className: 'text-foreground-muted' }
}

const dayKey = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`

type ActivityDay = 'today' | 'yesterday' | 'earlier'

const activityDay = (date: Date, now: Date): ActivityDay => {
  if (dayKey(date) === dayKey(now)) return 'today'
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (dayKey(date) === dayKey(yesterday)) return 'yesterday'
  return 'earlier'
}

/** Groups events by calendar day, newest first, keeping the order the server gave. */
export const groupActivityByDay = (items: PlatformActivityItem[], now = new Date()) => {
  const groups: { key: string; day: ActivityDay; date: Date; items: PlatformActivityItem[] }[] = []
  let currentKey = ''
  for (const item of items) {
    const date = new Date(item.createdAt)
    const key = dayKey(date)
    if (key !== currentKey) {
      currentKey = key
      groups.push({ key, day: activityDay(date, now), date, items: [] })
    }
    groups.at(-1)?.items.push(item)
  }
  return groups
}

const ActivityRow = ({ item }: { item: PlatformActivityItem }) => {
  const t = useTranslations('platform.overview.activity')
  const format = useFormatters()
  const { Icon, className } = activityIcon(item)
  return (
    <li className='grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 py-2'>
      <span className='grid size-7 place-items-center rounded-full bg-surface-band'>
        <Icon
          aria-hidden
          className={cn('size-3.5', className)}
        />
      </span>
      <span className='min-w-0 text-sm'>
        <span className='block [overflow-wrap:anywhere]'>
          {item.title}
          {item.target ? <span className='font-medium'>{` · ${item.target}`}</span> : null}
        </span>
        <span className='block text-xs text-foreground-muted'>
          {t('actor', { failed: String(item.outcome === 'failure'), actor: item.actor })}
        </span>
      </span>
      <time
        dateTime={item.createdAt}
        className='text-xs text-foreground-muted tabular-nums'
      >
        {format.clockTime(new Date(item.createdAt))}
      </time>
    </li>
  )
}

export const PlatformActivityContent = ({
  items,
  loading = false,
  error = false
}: {
  items?: PlatformActivityItem[]
  loading?: boolean
  error?: boolean
}) => {
  const t = useTranslations('platform.overview.activity')
  const tOverview = useTranslations('platform.overview')
  const format = useFormatter()
  const dayLabel = (group: ReturnType<typeof groupActivityByDay>[number]) =>
    group.day === 'earlier'
      ? format.dateTime(group.date, { weekday: 'long', day: 'numeric', month: 'long' })
      : t(group.day)
  let body
  if (loading) {
    body = (
      <ul
        role='status'
        aria-label={t('loading')}
        className='grid gap-1'
      >
        {Array.from({ length: 4 }, (_, index) => (
          <li
            key={index}
            className='grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 py-2'
          >
            <Skeleton className='size-7 rounded-full' />
            <Skeleton className='h-4 w-3/5' />
            <Skeleton className='h-3 w-10' />
          </li>
        ))}
      </ul>
    )
  } else if (error && !items) {
    body = (
      <Notice
        tone='warning'
        title={t('unavailable')}
        description={tOverview('refreshHint')}
      />
    )
  } else if (!items?.length) {
    body = <p className='text-sm text-foreground-muted'>{t('empty')}</p>
  } else {
    body = (
      <div className='grid gap-3'>
        {error ? (
          <Notice
            tone='warning'
            title={t('refreshFailedTitle')}
            description={t('refreshFailedDescription')}
          />
        ) : null}
        {groupActivityByDay(items).map(group => (
          <section
            key={group.key}
            aria-label={dayLabel(group)}
          >
            <h3 className='text-xs font-medium tracking-wide text-foreground-muted uppercase'>{dayLabel(group)}</h3>
            <ul className='mt-1'>
              {group.items.map(item => (
                <ActivityRow
                  key={item.id}
                  item={item}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>
    )
  }
  return (
    <Section
      surface='panel'
      title={t('title')}
      className='min-w-0'
      contentClassName='gap-3'
      titleClassName='items-center'
      headingSpacing='compact'
      actions={
        <ResourceLink
          href={auditLogHref}
          className='-my-2.5 inline-flex min-h-11 items-center gap-1 text-sm'
        >
          {t('auditLog')}
          <IconArrowRight
            aria-hidden
            className='size-4'
          />
        </ResourceLink>
      }
    >
      {body}
    </Section>
  )
}
