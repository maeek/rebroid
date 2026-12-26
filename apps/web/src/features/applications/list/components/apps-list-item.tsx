import {
  IconDeviceMobile,
  IconFileExport,
  IconPlayerPlayFilled,
  IconPlayerStopFilled,
  IconTrash,
  IconX
} from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useExportDeviceDefinition } from '@/features/applications/definition/export-device-definition'
import { cn } from '@/lib/utils'
import { isAppInProgress } from '@/shared/model/applications/app-gallery-status'
import { getAppStatusKey, getAppStatusLabel } from '@/shared/model/applications/app-status-label'
import { AppGalleryCard } from '@/shared/ui/app-icon/app-gallery-card'
import { deviceQuickActionClassName } from '@/shared/ui/device-frame/device-frame'
import { useAppsListContext } from './apps-list-context'
import type { AppGalleryItem } from '@/shared/contracts/application-gallery'
import type { Route } from 'next'

export const AppsListItem = ({
  liveScreenHref,
  app,
  identifier,
  showOwner = false,
  canClone = false,
  canStart,
  canStop,
  canDelete,
  canViewSnapshot = false
}: {
  liveScreenHref?: Route | null
  app: AppGalleryItem
  /** Tells it apart from another machine with the same name. */
  identifier?: string
  showOwner?: boolean
  canClone?: boolean
  canStart: boolean
  canStop: boolean
  canDelete: boolean
  canViewSnapshot?: boolean
}) => {
  const t = useTranslations('applications.list.item')
  const exportDefinition = useExportDeviceDefinition()
  const { isManaging, isBulkWorking, openPendingAppAction, selectedIds, startApp, startManaging, toggleSelected } =
    useAppsListContext()
  const busy = isAppInProgress(app.status, app.lifecycleStage) || isBulkWorking

  return (
    <AppGalleryCard
      as='div'
      launcher
      app={{
        id: app.id,
        name: app.name,
        icon: app.icon,
        status: app.status,
        statusKey: getAppStatusKey(app.status, app.lifecycleStage),
        statusLabel: getAppStatusLabel(app.status, app.lifecycleStage),
        ownerDisplayName: showOwner ? (app.ownerDisplayName ?? t('unknownOwner')) : null,
        // Most devices have the name of their app, which is not worth saying twice.
        detail: identifier ?? (app.apkLabel === app.name ? null : app.apkLabel),
        canClone,
        canViewSnapshot,
        displaySize: app.displaySize,
        egressRoute: app.egressRoute
      }}
      disabled={isBulkWorking}
      selection={
        isManaging
          ? {
              selected: selectedIds.has(app.id),
              onToggle: () => toggleSelected(app.id)
            }
          : undefined
      }
      onSelect={canStart || canStop || canDelete ? () => startManaging(app.id) : undefined}
      quickAction={
        (app.running ? canStop : canStart) && !busy ? (
          <Button
            type='button'
            variant='ghost'
            size='sm'
            aria-label={app.running ? t('stopNamed', { name: app.name }) : t('startNamed', { name: app.name })}
            className={cn(deviceQuickActionClassName, 'hover:text-white')}
            onClick={() => (app.running ? openPendingAppAction({ action: 'stop', app }) : void startApp(app))}
          >
            {app.running ? <IconPlayerStopFilled aria-hidden /> : <IconPlayerPlayFilled aria-hidden />}
            {app.running ? t('stop') : t('start')}
          </Button>
        ) : undefined
      }
      actions={
        <>
          {liveScreenHref && (
            <DropdownMenuItem asChild>
              <Link
                href={liveScreenHref}
                prefetch={false}
              >
                <IconDeviceMobile aria-hidden />
                {t('openLiveScreen')}
              </Link>
            </DropdownMenuItem>
          )}
          {(app.running ? canStop : canStart) ? (
            <DropdownMenuItem
              className='gap-2'
              disabled={busy}
              onClick={() => (app.running ? openPendingAppAction({ action: 'stop', app }) : void startApp(app))}
            >
              {app.running ? <IconPlayerStopFilled className='size-4' /> : <IconPlayerPlayFilled className='size-4' />}
              {app.running ? t('stopDevice') : t('startDevice')}
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem
            className='gap-2'
            onSelect={() => void exportDefinition(app.id)}
          >
            <IconFileExport className='size-4' />
            {t('exportDefinition')}
          </DropdownMenuItem>
          {canDelete ? (
            <DropdownMenuItem
              className='gap-2 text-danger'
              disabled={app.status === 'removing' || isBulkWorking}
              onClick={() => openPendingAppAction({ action: 'delete', app })}
            >
              {app.status === 'provisioning' ? <IconX className='size-4' /> : <IconTrash className='size-4' />}
              {app.status === 'provisioning' ? t('cancelAndDelete') : t('deleteDevice')}
            </DropdownMenuItem>
          ) : null}
        </>
      }
    />
  )
}
