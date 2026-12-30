'use client'

import { IconDeviceMobile, IconListDetails, IconPlayerPlay } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { AppIcon } from '@/shared/ui/app-icon/app-icon'
import { useAppStatusLabel } from '@/shared/ui/app-icon/use-app-status-label'
import { InventoryRow } from '@/shared/ui/inventory-row'
import { EgressRouteKey } from '@/shared/ui/network/egress-route-key'
import { managedDeviceAction, managedDeviceModel } from './managed-device-model'
import { useManagedDeviceActions, type ManagedDeviceAccess } from './use-managed-device-actions'
import type { AppGalleryItem } from '@/shared/contracts/application-gallery'
import type { MachineSelectionState } from '@/shared/model/machines/machine-inventory'
import type { MachineAction } from '@/shared/ui/machine-actions/machine-action'

export function ManagedDeviceRow({
  device,
  match,
  access,
  selection,
  selectionDisabled
}: {
  device: AppGalleryItem
  match: string | null
  access: ManagedDeviceAccess
  selection?: MachineSelectionState
  selectionDisabled: boolean
}) {
  const t = useTranslations('machines')
  const statusLabel = useAppStatusLabel()
  const { start, groups } = useManagedDeviceActions(device, access)
  const primary = managedDeviceAction(device, access)
  const about = { id: primary.action, label: t(`action.${primary.action}`) }
  let quickAction: MachineAction | undefined
  if (primary.href)
    quickAction = {
      ...about,
      icon: primary.action === 'openLiveScreen' ? IconDeviceMobile : IconListDetails,
      href: primary.href
    }
  else if (start) quickAction = { ...about, icon: IconPlayerPlay, disabled: selectionDisabled, onSelect: start }
  return (
    <InventoryRow
      device={device}
      href={managedDeviceModel.href(device)}
      match={match}
      facts={[t('source.managed'), device.ownerDisplayName].filter(Boolean).join(' · ')}
      status={statusLabel(device.status, device.lifecycleStage)}
      machine={{ kind: 'managed', id: device.id }}
      badge={device.egressRoute ? <EgressRouteKey route={device.egressRoute} /> : null}
      leading={
        <AppIcon
          appName={device.name}
          icon={device.icon}
          className='size-9'
        />
      }
      quickAction={quickAction}
      groups={groups}
      selection={selection}
      selectionDisabled={selectionDisabled}
    />
  )
}
