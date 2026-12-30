'use client'

import { useEffect, useRef, type KeyboardEvent } from 'react'
import { IconX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { createPortal } from 'react-dom'
import { useMediaQuery } from '@/hooks/use-media-query'
import { DataGridDetailsResize } from '@/shared/ui/data-grid/data-grid-details-resize'
import { sidePanelViewport, useSidePanel } from '@/shared/ui/side-panel'
import { closeCenterPanel, openCenterPanel, useCenterPanel } from './center-panel-state'
import { HeaderAction, NotificationCenter } from './notification-center'
import { useNotificationCounts } from './use-notification-center'

const OpenPanel = ({ withJobs, entryId }: { withJobs: boolean; entryId: string | null }) => {
  const t = useTranslations('shell.notifications')
  const panelRef = useRef<HTMLElement>(null)
  const { markAllRead } = useNotificationCounts(withJobs)
  useSidePanel(closeCenterPanel)
  useEffect(() => panelRef.current?.focus({ preventScroll: true }), [])

  const close = () => {
    markAllRead()
    closeCenterPanel()
  }

  return createPortal(
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Escape closes the panel from anywhere inside it.
    <aside
      ref={panelRef}
      data-slot='notification-panel'
      aria-label={t('title')}
      tabIndex={-1}
      className='fixed inset-y-2 right-2 z-30 flex w-(--grid-details-width) flex-col rounded-panel bg-surface-navigation text-foreground transition-opacity duration-150 ease-out outline-none focus-visible:ring-2 focus-visible:ring-ring starting:opacity-0 motion-reduce:transition-none'
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return
        event.preventDefault()
        close()
      }}
    >
      <DataGridDetailsResize panelRef={panelRef} />
      <NotificationCenter
        withJobs={withJobs}
        withFilter
        selectedId={entryId}
        onSelect={openCenterPanel}
        onFollow={() => undefined}
        actions={
          <HeaderAction
            label={t('closePanel')}
            icon={IconX}
            onClick={close}
          />
        }
      />
    </aside>,
    document.body
  )
}

/** The notification center beside any page, which makes room for it. Needs the width of a desktop. */
export const NotificationPanel = ({ withJobs }: { withJobs: boolean }) => {
  const { open, entryId } = useCenterPanel()
  const roomy = useMediaQuery(sidePanelViewport, false)
  return open && roomy ? (
    <OpenPanel
      withJobs={withJobs}
      entryId={entryId}
    />
  ) : null
}
