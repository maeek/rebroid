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
  IconRobot,
  IconTrash,
  IconUsers
} from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { getBff } from '@/lib/http/bff'
import { cn } from '@/lib/utils'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { PlatformActivityItem } from '@/shared/contracts/platform-operations'

export const platformActivityQueryKey = ['platform', 'activity'] as const
export const auditLogHref = '/security/audit-log'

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
  if (item.action.startsWith('automation')) return { Icon: IconRobot, className: 'text-info' }
  if (item.category === 'apk') return { Icon: IconPackage, className: 'text-info' }
  if (item.category === 'user' || item.category === 'group') return { Icon: IconUsers, className: 'text-info' }
  if (item.category === 'settings') return { Icon: IconAdjustments, className: 'text-foreground-muted' }
  return { Icon: IconActivity, className: 'text-foreground-muted' }
}

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })
const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' })

const dayKey = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`

const dayLabel = (date: Date, now: Date) => {
  if (dayKey(date) === dayKey(now)) return 'Today'
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (dayKey(date) === dayKey(yesterday)) return 'Yesterday'
  return dayFormat.format(date)
}

/** Groups events by calendar day, newest first, keeping the order the server gave. */
export const groupActivityByDay = (items: PlatformActivityItem[], now = new Date()) => {
  const groups: { label: string; items: PlatformActivityItem[] }[] = []
  let currentKey = ''
  for (const item of items) {
    const date = new Date(item.createdAt)
    const key = dayKey(date)
    if (key !== currentKey) {
      currentKey = key
      groups.push({ label: dayLabel(date, now), items: [] })
    }
    groups.at(-1)?.items.push(item)
  }
  return groups
}

const ActivityRow = ({ item }: { item: PlatformActivityItem }) => {
  const { Icon, className } = activityIcon(item)
  return (
    <li className='grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 py-2'>
      <span className='grid size-7 place-items-center rounded-full bg-surface-band'>
        <Icon
          aria-hidden
          className={cn('size-3.5', className)}
        />
      </span>
      <span className='min-w-0 pt-1 text-sm'>
        <span className='[overflow-wrap:anywhere]'>
          {item.title}
          {item.target ? <span className='font-medium'> · {item.target}</span> : null}
        </span>
        <span className='block text-xs text-foreground-muted'>
          {item.outcome === 'failure' ? 'Failed · ' : ''}by {item.actor}
        </span>
      </span>
      <time
        dateTime={item.createdAt}
        className='pt-1 text-xs text-foreground-muted tabular-nums'
      >
        {timeFormat.format(new Date(item.createdAt))}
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
  let body
  if (loading) {
    body = (
      <ul
        role='status'
        aria-label='Loading recent activity'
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
        title='Recent activity unavailable'
        description='Refresh Overview to try again.'
      />
    )
  } else if (!items?.length) {
    body = <p className='text-sm text-foreground-muted'>Device, workflow and settings changes will appear here.</p>
  } else {
    body = (
      <div className='grid gap-3'>
        {error ? (
          <Notice
            tone='warning'
            title='Recent activity could not be refreshed'
            description='Showing the last loaded events.'
          />
        ) : null}
        {groupActivityByDay(items).map(group => (
          <section
            key={group.label}
            aria-label={group.label}
          >
            <h3 className='text-xs font-medium tracking-wide text-foreground-muted uppercase'>{group.label}</h3>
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
      title='Recent activity'
      className='min-w-0'
      contentClassName='gap-3'
      titleClassName='items-center'
      headingSpacing='compact'
      actions={
        <ResourceLink
          href={auditLogHref}
          className='inline-flex min-h-11 items-center gap-1 text-sm'
        >
          Audit log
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
