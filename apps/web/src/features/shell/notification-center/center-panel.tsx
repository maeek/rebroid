'use client'

import { useEffect, useRef, type KeyboardEvent } from 'react'
import { IconX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { useMediaQuery } from '@/hooks/use-media-query'
import { SidePanel, SidePanelPresence, sidePanelViewport } from '@/shared/ui/side-panel'
import { closeCenterPanel, openCenterPanel, useCenterPanel } from './center-panel-state'
import { HeaderAction, NotificationCenter } from './notification-center'
import { useNotificationCounts } from './use-notification-center'

const OpenPanel = ({ withJobs, entryId }: { withJobs: boolean; entryId: string | null }) => {
  const t = useTranslations('shell.notifications')
  const panelRef = useRef<HTMLElement>(null)
  const { markAllRead } = useNotificationCounts(withJobs)
  useEffect(() => panelRef.current?.focus({ preventScroll: true }), [])

  const close = () => {
    markAllRead()
    closeCenterPanel()
  }

  return (
    <SidePanel
      panelRef={panelRef}
      data-slot='notification-panel'
      aria-label={t('title')}
      onReplaced={closeCenterPanel}
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return
        event.preventDefault()
        close()
      }}
    >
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
    </SidePanel>
  )
}

/** The notification center beside any page, which makes room for it. Needs the width of a desktop. */
export const NotificationPanel = ({ withJobs }: { withJobs: boolean }) => {
  const { open, entryId } = useCenterPanel()
  const roomy = useMediaQuery(sidePanelViewport, false)
  return (
    <SidePanelPresence ready={roomy}>
      {open && roomy ? (
        <OpenPanel
          withJobs={withJobs}
          entryId={entryId}
        />
      ) : null}
    </SidePanelPresence>
  )
}
