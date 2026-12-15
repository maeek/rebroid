'use client'

import { useEffect, useRef, useState } from 'react'
import { IconFilter } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import { Surface } from '@/components/ui/surface'
import { useDialogPayload } from '@/hooks/use-dialog-payload'
import { auditActorLabel, auditTargetLabel } from '@/shared/model/audit-event-presentation'
import { useActivityController, useActivityData } from '../activity-context'
import styles from '../activity-events.module.css'
import { useAuditMessages } from '../use-audit-messages'
import { ActivityEventDetail } from './activity-event-detail'
import type { ActivityEventNavigation } from './activity-event-detail'
import type { AuditEvent } from '@/shared/contracts/audit'

/* Room for the inspector beside a table that still shows its columns: 56rem at the default root size. */
const dockedMinWidth = 896

/**
 * Whether event details dock beside the table, from the width the activity area really has: a device's Activity
 * tab shares the screen with its display, so the window's width says little. Narrower areas use a bottom sheet.
 */
export const useDockedActivityInspector = () => {
  const [node, setNode] = useState<HTMLElement | null>(null)
  const [docked, setDocked] = useState(false)

  useEffect(() => {
    if (!node || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => setDocked(entry.contentRect.width >= dockedMinWidth))
    observer.observe(node)
    return () => observer.disconnect()
  }, [node])

  return { observe: setNode, docked }
}

const useInspectorProps = (event: AuditEvent | null) => {
  const t = useTranslations('settingsActivity.detail')
  const audit = useAuditMessages()
  const controller = useActivityController()
  const { application, loading } = useActivityData()
  const close = () => controller.setSelectedEvent(null)
  if (!event) return null

  const rows = controller.rows
  const index = rows.findIndex(row => row.id === event.id)
  const navigation: ActivityEventNavigation | undefined =
    index >= 0
      ? {
          index,
          total: rows.length,
          onPrevious: index > 0 ? () => controller.setSelectedEvent(rows[index - 1]) : undefined,
          onNext: index < rows.length - 1 ? () => controller.setSelectedEvent(rows[index + 1]) : undefined
        }
      : undefined

  // App activity is already scoped to one device and has no filters to narrow.
  const canFilter = !application && !loading
  const actorId = event.actorUserId
  const actions =
    canFilter && (actorId || event.resourceId) ? (
      <>
        {actorId ? (
          <Button
            variant='outline'
            size='sm'
            onClick={() => controller.setFilterValue('actor', actorId)}
          >
            <IconFilter />
            {t('eventsBy', { actor: auditActorLabel(event, audit) })}
          </Button>
        ) : null}
        {event.resourceId ? (
          <Button
            variant='outline'
            size='sm'
            onClick={() =>
              controller.pushParams({
                resourceType: event.resourceType ?? undefined,
                resourceId: event.resourceId ?? undefined
              })
            }
          >
            <IconFilter />
            {t('eventsOn', { target: auditTargetLabel(event, audit) })}
          </Button>
        ) : null}
      </>
    ) : null

  return { event, navigation, actions, onClose: close }
}

/** Event details docked beside the table on wide screens. Escape closes it; the table keeps focus and scroll. */
export const ActivityEventInspectorPanel = ({ docked }: { docked: boolean }) => {
  const t = useTranslations('settingsActivity.detail')
  const { selectedEvent } = useActivityController()
  const inspected = docked ? selectedEvent : null
  const props = useInspectorProps(inspected)
  // The control that opened the panel, usually the event's row, takes focus back when the panel closes from inside.
  const opener = useRef<HTMLElement | null>(null)
  const isOpen = Boolean(inspected)
  useEffect(() => {
    if (!isOpen) return
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    return () => {
      opener.current = null
    }
  }, [isOpen])
  if (!props) return null

  const close = () => {
    const target = opener.current
    props.onClose()
    if (target?.isConnected) target.focus()
  }

  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Escape from the panel's own controls closes it.
    <aside
      aria-label={t('panelLabel')}
      className={styles.inspector}
      onKeyDown={keyEvent => {
        if (keyEvent.key === 'Escape') close()
      }}
    >
      <Surface
        level='panel'
        className='grid max-h-full min-h-0 overflow-hidden'
      >
        <ActivityEventDetail
          {...props}
          onClose={close}
        />
      </Surface>
    </aside>
  )
}

/** Event details as a dialog on desktop, or a bottom sheet on mobile, where the area is too narrow to dock them. */
export const ActivityEventInspectorSheet = ({ docked }: { docked: boolean }) => {
  const t = useTranslations('settingsActivity.detail')
  const { selectedEvent, setSelectedEvent } = useActivityController()
  const { payload, onOpenChangeComplete } = useDialogPayload(docked ? null : selectedEvent)
  const props = useInspectorProps(payload)

  return (
    <ResponsiveDialog
      open={!docked && Boolean(selectedEvent)}
      onOpenChange={open => {
        if (!open) setSelectedEvent(null)
      }}
      onOpenChangeComplete={onOpenChangeComplete}
    >
      <ResponsiveDialogContent
        showCloseButton={false}
        drawerClassName='mx-auto max-h-[88dvh] sm:max-w-2xl'
        dialogClassName='grid max-h-[min(48rem,calc(100dvh-2rem))] grid-rows-[minmax(0,1fr)] gap-0 overflow-hidden p-0 sm:max-w-2xl sm:p-0'
      >
        <ResponsiveDialogDescription className='sr-only'>{t('sheetDescription')}</ResponsiveDialogDescription>
        {props ? (
          <ActivityEventDetail
            {...props}
            renderTitle={title => (
              <ResponsiveDialogTitle className='text-xl/7 font-medium tracking-normal'>{title}</ResponsiveDialogTitle>
            )}
          />
        ) : (
          <ResponsiveDialogTitle className='sr-only'>{t('sheetTitle')}</ResponsiveDialogTitle>
        )}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
