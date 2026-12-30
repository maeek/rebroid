'use client'

import { useState } from 'react'
import { IconBell, IconLayoutSidebarRightExpand } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { focusRingClassName } from '@/components/ui/surface'
import { useMediaQuery } from '@/hooks/use-media-query'
import { cn } from '@/lib/utils'
import { sidePanelViewport } from '@/shared/ui/side-panel'
import { closeCenterPanel, openCenterPanel, useCenterPanel } from '../../notification-center/center-panel-state'
import { HeaderAction, NotificationCenter } from '../../notification-center/notification-center'
import { useNotificationCounts } from '../../notification-center/use-notification-center'
import type { NavigationPopupPosition } from './popup-position'

/** Unread marker for entry points that open the inbox indirectly, such as the mobile More button. */
export const NotificationUnreadDot = ({ withJobs, className }: { withJobs: boolean; className?: string }) => {
  const t = useTranslations('shell.notifications')
  const { unread } = useNotificationCounts(withJobs)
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

/** A dot for news, or else a quiet one that says that something runs. */
const BellMark = ({ unread, running }: { unread: number; running: number }) => {
  if (unread === 0 && running === 0) return null
  return (
    <span
      aria-hidden='true'
      className={cn(
        'absolute top-2 right-2 size-2 rounded-full ring-2 ring-surface-navigation',
        unread > 0 ? 'bg-danger' : 'bg-primary motion-safe:animate-pulse'
      )}
    />
  )
}

export const NotificationBell = ({
  withJobs,
  popupPosition,
  className
}: {
  /** Whether the account may see what Rebroid does in the background, as administrators do. */
  withJobs: boolean
  popupPosition: NavigationPopupPosition
  className?: string
}) => {
  const t = useTranslations('shell.notifications')
  const { unread, running, markAllRead } = useNotificationCounts(withJobs)
  const [open, setOpen] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const roomy = useMediaQuery(sidePanelViewport, false)
  const panel = useCenterPanel()

  const change = (next: boolean) => {
    // The bell also closes the panel that it opened.
    if (next && panel.open && roomy) {
      markAllRead()
      closeCenterPanel()
      return
    }
    setOpen(next)
    if (next) setSelectedId(null)
    else markAllRead()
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
        <BellMark
          unread={unread}
          running={running}
        />
      </PopoverTrigger>
      <PopoverContent
        {...popupPosition}
        collisionPadding={8}
        className='flex max-h-[min(42rem,var(--available-height))] w-[min(27rem,calc(100vw-1rem))] flex-col p-0'
      >
        <NotificationCenter
          withJobs={withJobs}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onFollow={() => change(false)}
          actions={
            roomy ? (
              <HeaderAction
                label={t('openPanel')}
                icon={IconLayoutSidebarRightExpand}
                onClick={() => {
                  change(false)
                  openCenterPanel(selectedId)
                }}
              />
            ) : null
          }
        />
      </PopoverContent>
    </Popover>
  )
}
