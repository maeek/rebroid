'use client'

import { useRef, useState, type RefObject } from 'react'
import {
  IconAlertCircle,
  IconAlertTriangle,
  IconBell,
  IconCheck,
  IconChecks,
  IconInfoCircle,
  IconTrash,
  type Icon
} from '@tabler/icons-react'
import Link from 'next/link'
import { useFormatter, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { StateTransition } from '@/components/ui/state-transition'
import { focusRingClassName } from '@/components/ui/surface'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useMinuteClock } from '@/hooks/use-minute-clock'
import { useFormatters } from '@/lib/use-formatters'
import { cn } from '@/lib/utils'
import {
  clearNotifications,
  markNotificationsRead,
  type InboxNotification,
  type NotificationTone,
  useNotificationInbox
} from '@/shared/model/notifications/notification-inbox'
import type { NavigationPopupPosition } from './popup-position'
import motion from '@/components/ui/action-motion.module.css'

const toneIcons: Record<NotificationTone, Icon> = {
  neutral: IconInfoCircle,
  info: IconInfoCircle,
  success: IconCheck,
  warning: IconAlertTriangle,
  danger: IconAlertCircle
}

const toneTileClassNames: Record<NotificationTone, string> = {
  neutral: 'bg-primary/16',
  info: 'bg-info/16',
  success: 'bg-success/16',
  warning: 'bg-warning/18',
  danger: 'bg-danger/16'
}

const toneTextClassNames: Record<NotificationTone, string> = {
  neutral: 'text-primary',
  info: 'text-info',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger'
}

type DayGroup = 'Today' | 'Yesterday' | 'Earlier'

const startOfDay = (time: number) => new Date(time).setHours(0, 0, 0, 0)

const dayGroupOf = (createdAt: number, now: number): DayGroup => {
  const today = startOfDay(now)
  if (createdAt >= today) return 'Today'
  // One millisecond before midnight is still yesterday, whatever length daylight saving gives that day.
  if (createdAt >= startOfDay(today - 1)) return 'Yesterday'
  return 'Earlier'
}

/** Newest-first notifications split into day groups; one unlabelled group until the browser clock is known. */
export const groupNotificationsByDay = (items: readonly InboxNotification[], now: number | null) => {
  const groups: { label: DayGroup | null; items: InboxNotification[] }[] = []
  for (const item of items) {
    const label = now === null ? null : dayGroupOf(item.createdAt, now)
    const current = groups.at(-1)
    if (current && current.label === label) current.items.push(item)
    else groups.push({ label, items: [item] })
  }
  return groups
}

/** Unread marker for entry points that open the inbox indirectly, such as the mobile More button. */
export const NotificationUnreadDot = ({ className }: { className?: string }) => {
  const t = useTranslations('shell.notifications')
  const { unread } = useNotificationInbox()
  if (unread === 0) return null
  return (
    <>
      <span
        aria-hidden='true'
        className={cn(
          'pointer-events-none absolute size-2 rounded-full bg-danger ring-2 ring-surface-floating-control',
          className
        )}
      />
      <span className='sr-only'>{t('unreadHint')}</span>
    </>
  )
}

const HeaderAction = ({
  label,
  icon: Glyph,
  onClick,
  buttonRef
}: {
  label: string
  icon: Icon
  onClick: () => void
  buttonRef?: RefObject<HTMLButtonElement | null>
}) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <Button
        ref={buttonRef}
        type='button'
        variant='ghost'
        size='icon-sm'
        aria-label={label}
        className='text-foreground-muted hover:text-foreground'
        onClick={onClick}
      >
        <Glyph aria-hidden='true' />
      </Button>
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>
)

const NotificationTime = ({ createdAt, now }: { createdAt: number; now: number | null }) => {
  const format = useFormatters()
  const intl = useFormatter()
  // The clock is floored to the minute, so a notice from the last few seconds can be newer than it.
  const relative = now === null ? undefined : format.relativeTime(createdAt, Math.max(now, createdAt))
  return (
    <time
      dateTime={new Date(createdAt).toISOString()}
      title={intl.dateTime(createdAt, 'short')}
      className='shrink-0 text-xs whitespace-nowrap tabular-nums text-foreground-muted'
    >
      {relative ?? format.clockTime(createdAt)}
    </time>
  )
}

const NotificationRow = ({
  item,
  now,
  entering,
  onFollow
}: {
  item: InboxNotification
  now: number | null
  entering: boolean
  /** The link of the notice was followed. */
  onFollow: () => void
}) => {
  const t = useTranslations('shell.notifications')
  const Glyph = toneIcons[item.tone]
  return (
    <li
      className={cn(
        motion.control,
        'mx-1.5 grid grid-cols-[1.75rem_minmax(0,1fr)] gap-3 rounded-control p-2.5',
        !item.read && 'bg-foreground/4',
        item.href && 'relative hover:bg-control-hover',
        entering && motion.enter
      )}
    >
      <span
        aria-hidden='true'
        className={cn(
          motion.control,
          'smooth-corners flex size-7 items-center justify-center rounded-[0.625rem]',
          toneTextClassNames[item.tone],
          item.read ? 'bg-foreground/5 opacity-80' : toneTileClassNames[item.tone]
        )}
      >
        <Glyph className='size-4' />
      </span>
      <div className='grid min-w-0 gap-0.5 [overflow-wrap:anywhere]'>
        <div className='flex items-center gap-2'>
          <p className={cn('min-w-0 flex-1 text-sm leading-5', item.read ? 'text-foreground/80' : 'font-medium')}>
            {item.href ? (
              // The link covers the whole row.
              <Link
                href={item.href}
                className={cn('rounded-control after:absolute after:inset-0 after:content-[""]', focusRingClassName)}
                onClick={onFollow}
              >
                {item.title}
              </Link>
            ) : (
              item.title
            )}
            {item.read ? null : <span className='sr-only'> {t('unread')}</span>}
          </p>
          <span
            aria-hidden='true'
            className={cn(motion.control, 'size-1.5 shrink-0 rounded-full bg-primary', item.read && 'opacity-0')}
          />
          <NotificationTime
            createdAt={item.createdAt}
            now={now}
          />
        </div>
        {item.description ? <p className='text-sm leading-5 text-foreground-muted'>{item.description}</p> : null}
      </div>
    </li>
  )
}

const NotificationList = ({ items, onFollow }: { items: readonly InboxNotification[]; onFollow: () => void }) => {
  const t = useTranslations('shell.notifications.day')
  const now = useMinuteClock()
  // Rows already in the inbox when it opened appear with the popup; only arrivals while it is open fade in.
  const [initialIds] = useState(() => new Set(items.map(item => item.id)))
  return (
    <div className='scrollbar-thin min-h-0 overflow-y-auto overscroll-contain pb-2'>
      {groupNotificationsByDay(items, now).map(group => (
        <section key={group.label ?? 'all'}>
          {group.label ? (
            <h3 className='px-4 pt-2.5 pb-1 text-xs leading-4 text-foreground-muted'>{t(group.label)}</h3>
          ) : null}
          <ul className='grid gap-0.5'>
            {group.items.map(item => (
              <NotificationRow
                key={item.id}
                item={item}
                now={now}
                entering={!initialIds.has(item.id)}
                onFollow={onFollow}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

const EmptyInbox = () => {
  const t = useTranslations('shell.notifications')
  return (
    <div className='flex flex-col items-center gap-3 px-8 pt-5 pb-8 text-center'>
      <span
        aria-hidden='true'
        className='relative flex size-12 items-center justify-center rounded-panel bg-control text-foreground-muted ring-6 ring-foreground/3'
      >
        <IconBell
          className='size-5.5'
          stroke={1.75}
        />
        <span className='absolute -end-1 -bottom-1 flex size-4.5 items-center justify-center rounded-full bg-success text-success-foreground ring-3 ring-surface-elevated'>
          <IconCheck
            className='size-3'
            stroke={3}
          />
        </span>
      </span>
      <div className='grid gap-1'>
        <p className='text-sm font-medium'>{t('emptyTitle')}</p>
        <p className='text-sm text-foreground-muted'>{t('emptyDescription')}</p>
      </div>
    </div>
  )
}

export const NotificationBell = ({
  popupPosition,
  className
}: {
  popupPosition: NavigationPopupPosition
  className?: string
}) => {
  const t = useTranslations('shell.notifications')
  const { items, unread } = useNotificationInbox()
  const popupRef = useRef<HTMLDivElement>(null)
  const clearRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const change = (next: boolean) => {
    setOpen(next)
    if (!next) markNotificationsRead()
  }

  return (
    <Popover
      open={open}
      onOpenChange={change}
    >
      <PopoverTrigger
        aria-label={t('trigger', { unread })}
        className={cn(
          'touch-control relative inline-flex size-10 shrink-0 items-center justify-center rounded-control text-foreground-muted hover:bg-control-hover hover:text-foreground data-[popup-open]:bg-control-hover',
          focusRingClassName,
          className
        )}
      >
        <IconBell
          aria-hidden='true'
          className='size-4.5'
        />
        {unread > 0 ? (
          <span
            aria-hidden='true'
            className='absolute top-2 right-2 size-2 rounded-full bg-danger ring-2 ring-surface-navigation'
          />
        ) : null}
      </PopoverTrigger>
      <PopoverContent
        ref={popupRef}
        {...popupPosition}
        collisionPadding={8}
        className='flex max-h-[min(28rem,var(--available-height))] w-[min(22rem,calc(100vw-1rem))] flex-col p-0'
      >
        <div className='flex min-h-12 shrink-0 items-center gap-2 py-2 ps-4 pe-2'>
          <h2 className='text-sm font-medium'>{t('title')}</h2>
          {unread > 0 ? (
            <span className='rounded-control bg-primary/14 px-2 text-xs leading-5 font-medium text-primary'>
              {t('newCount', { count: unread })}
            </span>
          ) : null}
          {items.length > 0 ? (
            <div className='ms-auto flex items-center gap-0.5'>
              {unread > 0 ? (
                <HeaderAction
                  label={t('markAllRead')}
                  icon={IconChecks}
                  onClick={() => {
                    markNotificationsRead()
                    // The button leaves with the last unread item; keep focus inside the popup.
                    clearRef.current?.focus()
                  }}
                />
              ) : null}
              <HeaderAction
                label={t('clearAll')}
                icon={IconTrash}
                buttonRef={clearRef}
                onClick={() => {
                  clearNotifications()
                  popupRef.current?.focus()
                }}
              />
            </div>
          ) : null}
        </div>
        <StateTransition
          as='div'
          state={items.length === 0 ? 'empty' : 'list'}
          className='flex min-h-0 flex-col items-stretch gap-0'
        >
          {items.length === 0 ? (
            <EmptyInbox />
          ) : (
            <NotificationList
              items={items}
              onFollow={() => change(false)}
            />
          )}
        </StateTransition>
      </PopoverContent>
    </Popover>
  )
}
