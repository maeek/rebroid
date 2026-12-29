import { IconPlayerPlayFilled, IconPlayerStopFilled } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { getAppStatusKey, getAppStatusLabel } from '@/shared/model/applications/app-status-label'
import { AppGalleryCard } from '@/shared/ui/app-icon/app-gallery-card'
import { deviceQuickActionClassName } from '@/shared/ui/device-frame/device-frame'
import { useMachineActionsWait } from '@/shared/ui/machine-actions/machine-actions-wait'
import { useManagedDeviceActions, type ManagedDeviceAccess } from './use-managed-device-actions'
import type { AppGalleryItem } from '@/shared/contracts/application-gallery'
import type { MachineSelectionState } from '@/shared/model/machines/machine-inventory'

/** An Android device in the gallery: its phone, its name, a quick action and the menu of all of them. */
export const ManagedDeviceTile = ({
  device,
  identifier,
  access,
  canViewSnapshot,
  selection,
  selectionDisabled,
  onSelect
}: {
  device: AppGalleryItem
  /** Tells it apart from another machine with the same name. */
  identifier?: string
  access: ManagedDeviceAccess
  canViewSnapshot: boolean
  selection?: MachineSelectionState
  selectionDisabled: boolean
  /** Starts selecting machines with this one chosen. Left out where it cannot be selected. */
  onSelect?: () => void
}) => {
  const t = useTranslations('applications.list.item')
  const waiting = useMachineActionsWait()
  const { start, stop, busy, groups } = useManagedDeviceActions(device, access)
  const owned = device.ownerUserId === access.userId
  const change = stop ?? start
  const card = (
    <AppGalleryCard
      as='div'
      launcher
      app={{
        id: device.id,
        name: device.name,
        icon: device.icon,
        status: device.status,
        statusKey: getAppStatusKey(device.status, device.lifecycleStage),
        statusLabel: getAppStatusLabel(device.status, device.lifecycleStage),
        ownerDisplayName: owned ? null : (device.ownerDisplayName ?? t('unknownOwner')),
        // Most devices have the name of their app, which is not worth saying twice.
        detail: identifier ?? (device.apkLabel === device.name ? null : device.apkLabel),
        canViewSnapshot,
        displaySize: device.displaySize,
        egressRoute: device.egressRoute
      }}
      disabled={selectionDisabled}
      selection={selection === 'excluded' ? undefined : selection}
      onSelect={onSelect}
      groups={groups}
      quickAction={
        change && !busy ? (
          <Button
            type='button'
            variant='ghost'
            size='sm'
            aria-label={stop ? t('stopNamed', { name: device.name }) : t('startNamed', { name: device.name })}
            className={cn(deviceQuickActionClassName, 'hover:text-white')}
            disabled={waiting}
            onClick={change}
          >
            {stop ? <IconPlayerStopFilled aria-hidden /> : <IconPlayerPlayFilled aria-hidden />}
            {stop ? t('stop') : t('start')}
          </Button>
        ) : undefined
      }
    />
  )
  if (selection !== 'excluded') return card
  return (
    <div
      inert
      className='opacity-40'
    >
      {card}
    </div>
  )
}
