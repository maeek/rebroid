import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { resolveDeviceScreenRatio } from '@/shared/model/devices/device-screen-ratio'
import { matchesInventory, type InventoryFilters, type InventoryKind } from '@/shared/model/machines/machine-inventory'
import { machineKinds } from '@/shared/model/machines/machine-kinds'
import { ExternalDeviceArtwork } from '@/shared/ui/app-icon/external-device-artwork'
import { useExternalDeviceStateLabel } from '@/shared/ui/app-icon/use-app-status-label'
import { InventoryRow } from '@/shared/ui/inventory-row'
import { AvailabilityNotice } from '../pages/external-devices/availability-notice'
import { externalDeviceAction, externalDeviceModel } from './external-device-model'
import { ExternalDeviceInventoryTile } from './external-device-tile'
import type { ExternalDevice, ExternalDeviceAvailability } from '@/shared/contracts/external-device'

export type ExternalInventory = {
  devices: ExternalDevice[]
  availability: ExternalDeviceAvailability
  canEnroll: boolean
  canConnect: boolean
  canPreview: boolean
  administrator: boolean
  userId: string
}
const noDevices: ExternalDevice[] = []

/** External devices, as the machine list shows them. */
export function useExternalInventory({
  inventory,
  failed,
  filters,
  userId,
  selecting,
  mayAdd
}: {
  /** Null while the account cannot see external devices, or when they could not be read. */
  inventory: ExternalInventory | null
  failed: boolean
  filters: InventoryFilters
  userId: string
  /** Whether machines are being selected, which external devices cannot join. */
  selecting: boolean
  mayAdd: boolean
}): InventoryKind<ExternalDevice> {
  const t = useTranslations('machines')
  const stateLabel = useExternalDeviceStateLabel()
  const all = inventory?.devices ?? noDevices
  const access = {
    userId,
    canEnroll: inventory?.canEnroll === true,
    canConnect: inventory?.canConnect === true,
    externalEnabled: inventory?.availability.enabled === true
  }
  const unavailableStatus = inventory?.availability.status === 'available' ? null : inventory?.availability.status
  return {
    id: 'external',
    model: externalDeviceModel,
    pageParam: 'externalPage',
    shown: inventory !== null || failed,
    all,
    rows: all.filter(device => matchesInventory(device, externalDeviceModel, filters, userId)),
    failed,
    selectable: false,
    addTile: mayAdd ? { href: machineKinds.external.newHref, labelKey: 'external' } : undefined,
    detail: device => stateLabel(device.connection.state),
    ratio: (device, remembered) => resolveDeviceScreenRatio(remembered, device.connection.displaySize),
    row: device => {
      const primary = externalDeviceAction(device, access)
      return (
        <InventoryRow
          key={device.id}
          leading={<ExternalDeviceArtwork />}
          device={device}
          href={externalDeviceModel.href(device)}
          facts={`${t('source.external')} · ${device.transport.toUpperCase()}`}
          status={stateLabel(device.connection.state)}
        >
          <Button
            asChild
            size='sm'
            variant='secondary'
          >
            <Link href={primary.href}>{t(`action.${primary.action}`)}</Link>
          </Button>
        </InventoryRow>
      )
    },
    tile: (device, identifier) => {
      const primary = externalDeviceAction(device, access)
      return (
        <ExternalDeviceInventoryTile
          key={device.id + ':' + (device.connection.attachmentId ?? '')}
          device={device}
          canUse={device.ownerUserId === userId && access.canConnect && access.externalEnabled}
          canPreview={!!inventory?.canPreview}
          identifier={identifier}
          primaryAction={{ label: t(`action.${primary.action}`), href: primary.href }}
          inactive={selecting}
        />
      )
    },
    notices: inventory && unavailableStatus && (
      <AvailabilityNotice
        status={unavailableStatus}
        administrator={inventory.administrator}
      />
    )
  }
}
