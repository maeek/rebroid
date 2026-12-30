import {
  IconAppWindow,
  IconDeviceMobile,
  IconListDetails,
  IconPlugConnected,
  IconPlugConnectedX
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { externalDeviceHref } from '@/shared/model/applications/external-device-links'
import { resolveDeviceScreenRatio } from '@/shared/model/devices/device-screen-ratio'
import { matchesInventory, type InventoryFilters, type InventoryKind } from '@/shared/model/machines/machine-inventory'
import { ExternalDeviceArtwork } from '@/shared/ui/app-icon/external-device-artwork'
import { useExternalDeviceStateLabel } from '@/shared/ui/app-icon/use-app-status-label'
import { InventoryRow } from '@/shared/ui/inventory-row'
import { machineActionGroups, type MachineAction } from '@/shared/ui/machine-actions/machine-action'
import { AvailabilityNotice } from '../pages/external-devices/availability-notice'
import { useDeviceDisconnect } from '../pages/external-devices/device-disconnect'
import { externalDeviceAction, externalDeviceModel } from './external-device-model'
import { ExternalDeviceInventoryTile } from './external-device-tile'
import type { ExternalDevice, ExternalDeviceAvailability } from '@/shared/contracts/external-device'

type ExternalInventory = {
  devices: ExternalDevice[]
  availability: ExternalDeviceAvailability
  canEnroll: boolean
  canConnect: boolean
  canPreview: boolean
  administrator: boolean
  userId: string
}
/** What was read of them. `error` also when it is not known whether they are on. */
export type ExternalInventoryRead = {
  /** Null while the account cannot see external devices, or when they could not be read. */
  external: ExternalInventory | null
  error: boolean
}
const noDevices: ExternalDevice[] = []
const actionIcons = {
  details: IconListDetails,
  openLiveScreen: IconDeviceMobile,
  verify: IconPlugConnected,
  reconnect: IconPlugConnected
} as const

/** External devices, as the machine list shows them. */
export function useExternalInventory({
  inventory: read,
  filters,
  userId,
  selecting
}: {
  /** Undefined until it is read. */
  inventory: ExternalInventoryRead | undefined
  filters: InventoryFilters
  userId: string
  /** Whether machines are being selected, which external devices cannot join. */
  selecting: boolean
}): InventoryKind<ExternalDevice> {
  const t = useTranslations('machines')
  const tActions = useTranslations('sharedUi.machineActions')
  const tDisconnect = useTranslations('applications.externalDevices.disconnect')
  const stateLabel = useExternalDeviceStateLabel()
  const { pending: disconnecting, disconnect, dialog } = useDeviceDisconnect()
  const inventory = read?.external ?? null
  const failed = read?.error === true
  const all = inventory?.devices ?? noDevices
  const access = {
    userId,
    canEnroll: inventory?.canEnroll === true,
    canConnect: inventory?.canConnect === true,
    externalEnabled: inventory?.availability.enabled === true
  }
  const unavailableStatus = inventory?.availability.status === 'available' ? null : inventory?.availability.status
  const actionsOf = (device: ExternalDevice) => {
    const { action, href } = externalDeviceAction(device, access)
    const primary = {
      id: action,
      label: t(`action.${action}`),
      icon: actionIcons[action],
      href
    } satisfies MachineAction
    const groups = machineActionGroups({
      open: [
        { id: 'open', label: tActions('open'), icon: IconAppWindow, href: externalDeviceModel.href(device) },
        action !== 'details' && primary
      ],
      power: [
        device.connection.state === 'ready' &&
          (device.ownerUserId === userId || !!inventory?.administrator) && {
            id: 'disconnect',
            label: tDisconnect('action'),
            icon: IconPlugConnectedX,
            disabled: disconnecting,
            onSelect: () => disconnect(device.id)
          }
      ],
      edit: [
        {
          id: 'connection',
          label: tActions('connection'),
          icon: IconPlugConnected,
          href: externalDeviceHref(device.id, 'connection')
        }
      ]
    })
    return { primary, groups }
  }
  return {
    id: 'external',
    model: externalDeviceModel,
    pageParam: 'externalPage',
    shown: inventory !== null || failed,
    pending: read === undefined,
    all,
    rows: all.filter(device => matchesInventory(device, externalDeviceModel, filters, userId)),
    failed,
    detail: device => stateLabel(device.connection.state),
    ratio: (device, remembered) => resolveDeviceScreenRatio(remembered, device.connection.displaySize),
    row: device => {
      const { primary, groups } = actionsOf(device)
      return (
        <InventoryRow
          key={device.id}
          leading={<ExternalDeviceArtwork className='size-9' />}
          device={device}
          href={externalDeviceModel.href(device)}
          facts={`${t('source.external')} · ${device.transport.toUpperCase()}`}
          status={stateLabel(device.connection.state)}
          machine={{ kind: 'external', id: device.id }}
          quickAction={primary}
          groups={groups}
        />
      )
    },
    tile: (device, identifier) => {
      const { primary, groups } = actionsOf(device)
      return (
        <ExternalDeviceInventoryTile
          key={device.id + ':' + (device.connection.attachmentId ?? '')}
          device={device}
          canUse={device.ownerUserId === userId && access.canConnect && access.externalEnabled}
          canPreview={!!inventory?.canPreview}
          identifier={identifier}
          primaryAction={primary}
          groups={groups}
          inactive={selecting}
        />
      )
    },
    dialogs: dialog,
    notices: inventory && unavailableStatus && (
      <AvailabilityNotice
        status={unavailableStatus}
        administrator={inventory.administrator}
      />
    )
  }
}
