'use client'

import { useMemo } from 'react'
import { IconPlugConnected } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { useFormatters } from '@/lib/use-formatters'
import { matchesInventory, type InventoryFilters, type InventoryKind } from '@/shared/model/machines/machine-inventory'
import { remoteDesktopAddress, remoteDesktopViewerHref } from '@/shared/model/machines/remote-desktop'
import { desktopFrameRatio } from '@/shared/ui/desktop-frame/desktop-frame'
import { InventoryRow } from '@/shared/ui/inventory-row'
import { MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'
import { isRemoteDesktopProtocol } from '../protocol'
import { RelayMissingNotice } from '../relay-missing-notice'
import { useProtocolName } from '../use-protocol-name'
import {
  toRemoteDesktopListItems,
  type RemoteDesktopInventory,
  type RemoteDesktopListItem
} from './remote-desktop-inventory'
import { remoteDesktopModel } from './remote-desktop-model'
import { RemoteDesktopTile } from './remote-desktop-tile'

const noItems: RemoteDesktopListItem[] = []

/**
 * Remote desktops, as the machine list shows them. Rebroid only knows what was saved, so they have no state and no
 * preview, and the page's own read is all there is to ask.
 */
export function useRemoteDesktopInventory({
  inventory,
  filters,
  userId,
  showOwner,
  selecting
}: {
  inventory: RemoteDesktopInventory
  filters: InventoryFilters
  userId: string
  showOwner: boolean
  /** Whether machines are being selected, which remote desktops cannot join. */
  selecting: boolean
}): InventoryKind<RemoteDesktopListItem> {
  const t = useTranslations('remoteDesktops')
  const tMachines = useTranslations('machines')
  const formatters = useFormatters()
  const protocolName = useProtocolName()
  const ready = inventory.status === 'ready' ? inventory : null
  const list = ready?.list
  const ownerNames = ready?.ownerNames
  const all = useMemo(
    () => (list ? toRemoteDesktopListItems(list.remoteDesktops, ownerNames) : noItems),
    [list, ownerNames]
  )
  const rows = useMemo(
    () => all.filter(item => matchesInventory(item, remoteDesktopModel, filters, userId)),
    [all, filters, userId]
  )

  const detailOf = ({ desktop, ownerDisplayName }: RemoteDesktopListItem) =>
    [protocolName(desktop.protocol), remoteDesktopAddress(desktop), showOwner ? ownerDisplayName : null]
      .filter(Boolean)
      .join(' · ')
  const captionOf = (item: RemoteDesktopListItem) => `${tMachines('source.remote')} · ${detailOf(item)}`
  const openedText = ({ desktop: { lastOpenedAt } }: RemoteDesktopListItem) =>
    lastOpenedAt ? t('opened', { when: formatters.dateTime(lastOpenedAt) }) : t('neverOpened')
  const connectTo = ({ id, desktop }: RemoteDesktopListItem) =>
    ready?.abilities.open && ready.list.available && isRemoteDesktopProtocol(desktop.protocol)
      ? { href: remoteDesktopViewerHref(id), label: t('connect'), icon: <IconPlugConnected aria-hidden /> }
      : undefined

  return {
    id: 'remote',
    model: remoteDesktopModel,
    pageParam: 'remotePage',
    shown: inventory.status !== 'hidden',
    all,
    rows,
    failed: inventory.status === 'unavailable',
    selectable: false,
    detail: detailOf,
    ratio: () => desktopFrameRatio,
    row: item => {
      const connect = connectTo(item)
      return (
        <InventoryRow
          key={item.id}
          leading={
            <MachineIconTile
              icon={null}
              compact
            />
          }
          device={item}
          href={remoteDesktopModel.href(item)}
          facts={captionOf(item)}
          status={openedText(item)}
        >
          {connect ? (
            <Button
              asChild
              size='sm'
              variant='secondary'
            >
              <Link
                href={connect.href}
                prefetch={false}
                aria-label={tMachines('tile.quickAction', { action: connect.label, name: item.name })}
              >
                {connect.icon}
                {connect.label}
              </Link>
            </Button>
          ) : null}
        </InventoryRow>
      )
    },
    tile: (item, identifier) => (
      <RemoteDesktopTile
        key={item.id}
        item={item}
        caption={captionOf(item)}
        opened={openedText(item)}
        identifier={identifier}
        connect={selecting ? undefined : connectTo(item)}
        inactive={selecting}
      />
    ),
    // Without any saved there is nothing it would explain.
    notices: list && !list.available && all.length > 0 ? <RelayMissingNotice /> : undefined
  }
}
