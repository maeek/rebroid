'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { useFormatters } from '@/lib/use-formatters'
import { deleteRemoteDesktopsAction } from '@/server/orchestrator/remote-desktops/actions'
import { useRemoteDesktopActions } from '@/shared/machine-actions/remote-desktop/use-remote-desktop-actions'
import {
  machineSelectionPart,
  machineSelectionState,
  matchesInventory,
  type InventoryFilters,
  type InventoryKind,
  type InventorySelection
} from '@/shared/model/machines/machine-inventory'
import { remoteDesktopAddress } from '@/shared/model/machines/remote-desktop'
import { runBulkAction } from '@/shared/ui/data-grid/run-bulk-action'
import { InventoryRow } from '@/shared/ui/inventory-row'
import { MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'
import { machineTileRatio } from '@/shared/ui/machine-tile/machine-tile'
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
  selection
}: {
  /** Undefined until it is read. */
  inventory: RemoteDesktopInventory | undefined
  filters: InventoryFilters
  userId: string
  showOwner: boolean
  selection: InventorySelection
}): InventoryKind<RemoteDesktopListItem> {
  const t = useTranslations('remoteDesktops')
  const tMachines = useTranslations('machines')
  const formatters = useFormatters()
  const protocolName = useProtocolName()
  const failureText = useFailureText()
  const router = useRouter()
  const refresh = () => router.refresh()
  const actions = useRemoteDesktopActions({ onChanged: refresh, onDeleted: refresh })
  const [working, setWorking] = useState(false)
  const ready = inventory?.status === 'ready' ? inventory : null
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

  const selected = rows.filter(({ id }) => selection.ids.has(id))
  const part = machineSelectionPart({
    working,
    actions: {
      delete: ready?.abilities.create
        ? {
            targets: selected,
            consequence: t('bulk.consequence'),
            run: async () => {
              setWorking(true)
              try {
                const { succeededIds } = await runBulkAction(
                  failureText,
                  selected,
                  items => deleteRemoteDesktopsAction(items.map(({ id }) => id)),
                  { successTitle: t('bulk.done'), failureTitle: t('bulk.failed') }
                )
                refresh()
                return new Set(succeededIds)
              } finally {
                setWorking(false)
              }
            }
          }
        : undefined
    }
  })
  const cardProps = (item: RemoteDesktopListItem) => {
    const groups = ready ? actions.groupsFor(item.desktop, ready.abilities, { available: ready.list.available }) : []
    return {
      groups,
      quickAction: groups.flatMap(group => group.actions).find(({ id }) => id === 'connect'),
      selection: machineSelectionState(selection, part, item.id)
    }
  }

  return {
    id: 'remote',
    model: remoteDesktopModel,
    pageParam: 'remotePage',
    shown: inventory !== undefined && inventory.status !== 'hidden',
    pending: inventory === undefined,
    all,
    rows,
    failed: inventory?.status === 'unavailable',
    selection: part,
    detail: detailOf,
    ratio: () => machineTileRatio,
    row: item => (
      <InventoryRow
        key={item.id}
        leading={
          <MachineIconTile
            icon={null}
            name={item.name}
            color={item.desktop.color}
            className='size-9'
            glyphClassName='size-6'
          />
        }
        device={item}
        href={remoteDesktopModel.href(item)}
        facts={captionOf(item)}
        status={openedText(item)}
        selectionDisabled={working}
        {...cardProps(item)}
      />
    ),
    tile: (item, identifier) => (
      <RemoteDesktopTile
        key={item.id}
        item={item}
        caption={captionOf(item)}
        note={openedText(item)}
        identifier={identifier}
        onSelect={part && (() => selection.start([item.id]))}
        {...cardProps(item)}
      />
    ),
    // Without any saved there is nothing it would explain.
    notices: list && !list.available && all.length > 0 ? <RelayMissingNotice /> : undefined,
    dialogs: actions.dialogs
  }
}
