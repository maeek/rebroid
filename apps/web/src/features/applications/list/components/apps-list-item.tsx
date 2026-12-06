import { IconDeviceMobile, IconPlayerPlayFilled, IconPlayerStopFilled, IconTrash, IconX } from '@tabler/icons-react'
import Link from 'next/link'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { isAppInProgress } from '@/shared/model/applications/app-gallery-status'
import { getAppStatusLabel } from '@/shared/model/applications/app-status-label'
import { AppGalleryCard } from '@/shared/ui/app-icon/app-gallery-card'
import { useAppsListContext } from './apps-list-context'
import type { AppGalleryItem } from '@/shared/contracts/application-gallery'

export const AppsListItem = ({
  as,
  launcher = false,
  liveScreenHref,
  app,
  showOwner = false,
  canClone = false,
  canStart,
  canStop,
  canDelete,
  canViewSnapshot = false
}: {
  as?: 'li' | 'div'
  launcher?: boolean
  liveScreenHref?: string | null
  app: AppGalleryItem
  showOwner?: boolean
  canClone?: boolean
  canStart: boolean
  canStop: boolean
  canDelete: boolean
  canViewSnapshot?: boolean
}) => {
  const { isManaging, isBulkWorking, openPendingAppAction, selectedIds, startApp, startManaging, toggleSelected } =
    useAppsListContext()
  const busy = isAppInProgress(app.status, app.lifecycleStage) || isBulkWorking

  const noun = launcher ? 'device' : 'app'
  return (
    <AppGalleryCard
      as={as}
      launcher={launcher}
      app={{
        id: app.id,
        name: app.name,
        icon: app.icon,
        status: app.status,
        statusLabel: getAppStatusLabel(app.status, app.lifecycleStage),
        ownerDisplayName: showOwner ? (app.ownerDisplayName ?? 'Unknown owner') : null,
        canClone,
        canViewSnapshot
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
      onSelect={canStop || canDelete ? () => startManaging(app.id) : undefined}
      actions={
        <>
          {liveScreenHref && (
            <DropdownMenuItem asChild>
              <Link
                href={liveScreenHref}
                prefetch={false}
              >
                <IconDeviceMobile aria-hidden />
                Open live screen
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
              {app.running ? `Stop ${noun}…` : `Start ${noun}`}
            </DropdownMenuItem>
          ) : null}
          {canDelete ? (
            <DropdownMenuItem
              className='gap-2 text-danger'
              disabled={app.status === 'removing' || isBulkWorking}
              onClick={() => openPendingAppAction({ action: 'delete', app })}
            >
              {app.status === 'provisioning' ? <IconX className='size-4' /> : <IconTrash className='size-4' />}
              {app.status === 'provisioning' ? 'Cancel and delete…' : `Delete ${noun}…`}
            </DropdownMenuItem>
          ) : null}
        </>
      }
    />
  )
}
