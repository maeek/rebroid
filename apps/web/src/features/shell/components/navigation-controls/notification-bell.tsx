'use client'

import { IconAlertTriangle, IconBell, IconCheck, IconInfoCircle, type Icon } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { focusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import {
  clearNotifications,
  markNotificationsRead,
  type NotificationTone,
  useNotificationInbox
} from '@/shared/model/notifications/notification-inbox'
import type { NavigationPopupPosition } from './popup-position'

const toneIcons: Record<NotificationTone, Icon> = {
  neutral: IconInfoCircle,
  info: IconInfoCircle,
  success: IconCheck,
  warning: IconAlertTriangle,
  danger: IconAlertTriangle
}

const toneClassNames: Record<NotificationTone, string> = {
  neutral: 'bg-primary/16 text-primary',
  info: 'bg-info/16 text-info',
  success: 'bg-success/16 text-success',
  warning: 'bg-warning/18 text-warning',
  danger: 'bg-danger/16 text-danger'
}

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })

/** Unread marker for entry points that open the inbox indirectly, such as the mobile More button. */
export const NotificationUnreadDot = ({ className }: { className?: string }) => {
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
      <span className='sr-only'>, unread notifications</span>
    </>
  )
}

export const NotificationBell = ({
  popupPosition,
  className
}: {
  popupPosition: NavigationPopupPosition
  className?: string
}) => {
  const { items, unread } = useNotificationInbox()

  return (
    <Popover
      onOpenChange={open => {
        if (!open) markNotificationsRead()
      }}
    >
      <PopoverTrigger
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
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
        {...popupPosition}
        collisionPadding={8}
        className='flex max-h-[min(28rem,var(--available-height))] w-[min(22rem,calc(100vw-1rem))] flex-col p-0'
      >
        <div className='flex shrink-0 items-center justify-between gap-2 border-b border-surface-border/40 py-2 ps-4 pe-2'>
          <h2 className='text-sm font-medium'>Notifications</h2>
          {items.length > 0 ? (
            <Button
              type='button'
              variant='ghost'
              size='sm'
              onClick={clearNotifications}
            >
              Clear
            </Button>
          ) : null}
        </div>
        {items.length === 0 ? (
          <p className='px-4 py-6 text-center text-sm text-foreground-muted'>
            Errors and background results you miss show up here.
          </p>
        ) : (
          <ul className='scrollbar-thin min-h-0 overflow-y-auto overscroll-contain py-1'>
            {items.map(item => {
              const Glyph = toneIcons[item.tone]
              return (
                <li
                  key={item.id}
                  className='flex items-start gap-3 px-4 py-2.5'
                >
                  <span
                    aria-hidden='true'
                    className={cn(
                      'mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full',
                      toneClassNames[item.tone]
                    )}
                  >
                    <Glyph className='size-3.5' />
                  </span>
                  <div className='grid min-w-0 flex-1 gap-0.5 [overflow-wrap:anywhere]'>
                    <p className='text-sm leading-5 font-medium'>
                      {item.title}
                      {item.read ? null : <span className='sr-only'> (unread)</span>}
                    </p>
                    {item.description ? (
                      <p className='text-sm leading-5 text-foreground-muted'>{item.description}</p>
                    ) : null}
                  </div>
                  <time
                    dateTime={new Date(item.createdAt).toISOString()}
                    className='shrink-0 pt-0.5 text-xs tabular-nums text-foreground-muted'
                  >
                    {timeFormat.format(item.createdAt)}
                  </time>
                </li>
              )
            })}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  )
}
