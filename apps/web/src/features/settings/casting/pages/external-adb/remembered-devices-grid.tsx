'use client'

import { useMemo, useState } from 'react'
import { IconShieldOff } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { Notice } from '@/components/ui/notice'
import { RowActionButton } from '@/components/ui/row-actions'
import { toast } from '@/hooks/use-toast'
import { useValueChange } from '@/hooks/use-value-change'
import { forgetRememberedExternalDevicesAction } from '@/server/orchestrator/external-devices/broker-actions'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import type { ExternalDevice } from '@/shared/contracts/external-device'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import type { SortingState } from '@tanstack/react-table'

/** The orchestrator forgets at most this many devices in one request. */
const maxForgottenAtOnce = 500

const transportLabel = { usb: 'USB', tcp: 'TCP' } satisfies Record<ExternalDevice['transport'], string>

const ownerName = (owners: ReadonlyMap<string, string>, device: ExternalDevice) =>
  owners.get(device.ownerUserId) ?? device.ownerUserId

const sortDevices = (devices: ExternalDevice[], sorting: SortingState, owners: ReadonlyMap<string, string>) => {
  const active = sorting.length ? sorting : [{ id: 'name', desc: false }]
  return devices.toSorted((left, right) => {
    for (const { id, desc } of active) {
      let result = 0
      if (id === 'name') result = left.name.localeCompare(right.name)
      if (id === 'owner') result = ownerName(owners, left).localeCompare(ownerName(owners, right))
      if (id === 'transport') result = left.transport.localeCompare(right.transport)
      if (id === 'until')
        result =
          (left.rememberedUntil ? Date.parse(left.rememberedUntil) : Infinity) -
          (right.rememberedUntil ? Date.parse(right.rememberedUntil) : Infinity)
      if (Number.isNaN(result)) result = 0
      if (result) return desc ? -result : result
    }
    return left.id.localeCompare(right.id)
  })
}

const forgetCopy = (devices: readonly ExternalDevice[]) => {
  const count = devices.length
  return {
    title: count === 1 ? `Stop remembering ${devices[0].name}?` : `Stop remembering ${count} devices?`,
    description:
      (count === 1 ? 'The device asks' : 'Each device asks') +
      ' for verification on its next connection, and workflows can no longer connect to it on their own. ' +
      'Current connections stay open.',
    confirmLabel: count === 1 ? 'Stop remembering' : `Stop remembering ${count} devices`
  }
}

/**
 * Remembered devices of every account. Administrators can stop remembering them one at a time or in bulk, which has
 * the same effect as the owner's own Stop remembering.
 */
export const RememberedDevicesGrid = ({
  devices: initialDevices,
  owners,
  loading = false
}: {
  /** `null` when the orchestrator could not list them. */
  devices?: ExternalDevice[] | null
  owners: Array<{ id: string; name: string }>
  loading?: boolean
}) => {
  const [devices, setDevices] = useState(initialDevices ?? [])
  useValueChange([initialDevices], () => setDevices(initialDevices ?? []))
  const [sorting, setSorting] = useState<SortingState>([{ id: 'name', desc: false }])
  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch] = useState('')
  const [target, setTarget] = useState<ExternalDevice[]>([])
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const ownerNames = useMemo(() => new Map(owners.map(owner => [owner.id, owner.name])), [owners])
  const { rows, searchItems, focusRow } = useLocalGridSearch(
    devices,
    search,
    device => ({
      key: device.id,
      title: device.name,
      detail: ownerName(ownerNames, device),
      keywords: `${device.name} ${ownerName(ownerNames, device)} ${transportLabel[device.transport]}`
    }),
    () => {
      setSearchDraft('')
      setSearch('')
    }
  )
  const sorted = useMemo(() => sortDevices(rows, sorting, ownerNames), [rows, sorting, ownerNames])
  // Select from the rows on screen: a device hidden by search leaves the selection and is never forgotten with it.
  const { selectedIds, setSelectedIds, deselect } = useRowSelection(sorted)
  const selected = sorted.filter(device => selectedIds.has(device.id))
  const unavailable = initialDevices === null && !loading

  const columns = useMemo<DataGridColumnDef<ExternalDevice>[]>(
    () => [
      {
        id: 'name',
        accessorFn: device => device.name,
        header: 'Device',
        size: 220,
        enableHiding: false,
        meta: { compactSlot: 'title', mobile: 'title', label: 'Device', skeleton: { kind: 'text', width: 'w-32' } },
        cell: ({ row }) => <span className='truncate font-medium'>{row.original.name}</span>
      },
      {
        id: 'owner',
        accessorFn: device => ownerName(ownerNames, device),
        header: 'Owner',
        size: 180,
        meta: { mobile: 'subtitle', label: 'Owner', skeleton: { kind: 'text', width: 'w-24' } },
        cell: ({ row }) => <span className='truncate'>{ownerName(ownerNames, row.original)}</span>
      },
      {
        id: 'transport',
        accessorFn: device => transportLabel[device.transport],
        header: 'Connection',
        size: 110,
        meta: { mobile: 'trailing', label: 'Connection', skeleton: { kind: 'text', width: 'w-10' } },
        cell: ({ row }) => transportLabel[row.original.transport]
      },
      {
        id: 'until',
        accessorFn: device => device.rememberedUntil ?? '',
        header: 'Remembered until',
        size: 170,
        meta: {
          kind: 'time',
          compactSlot: 'details',
          showCompactLabel: true,
          label: 'Remembered until',
          skeleton: { kind: 'text', width: 'w-20' }
        },
        cell: ({ row }) =>
          row.original.rememberedUntil ? (
            <DataGridTime value={row.original.rememberedUntil} />
          ) : (
            <span className='text-foreground-muted'>Until forgotten</span>
          )
      },
      {
        id: 'workflows',
        accessorFn: device => (device.unattendedConnect ? 'Allowed' : 'Not allowed'),
        header: 'Workflow connections',
        size: 170,
        enableSorting: false,
        meta: { compactSlot: 'details', showCompactLabel: true, label: 'Workflow connections' },
        cell: ({ row }) =>
          row.original.unattendedConnect ? 'Allowed' : <span className='text-foreground-muted'>Not allowed</span>
      }
    ],
    [ownerNames]
  )

  const ask = (devicesToForget: ExternalDevice[]) => {
    if (pending || !devicesToForget.length) return
    setError('')
    setTarget(devicesToForget)
  }

  const forget = async () => {
    if (pending || !target.length) return
    if (target.length > maxForgottenAtOnce) {
      setError(`Select up to ${maxForgottenAtOnce} devices at a time.`)
      return
    }
    setPending(true)
    setError('')
    try {
      const result = await forgetRememberedExternalDevicesAction({ ids: target.map(device => device.id) })
      if (!result.ok) {
        setError(`${result.error.message} Reference ${result.requestId}.`)
        return
      }
      // A device missing from the result was removed meanwhile, so it is not remembered either.
      const forgotten = new Set(target.map(device => device.id))
      setDevices(current => current.filter(device => !forgotten.has(device.id)))
      deselect(forgotten)
      toast({
        variant: 'success',
        title: target.length === 1 ? `${target[0].name} is no longer remembered` : `${target.length} devices forgotten`,
        description: 'They ask for verification on their next connection.'
      })
      setTarget([])
    } catch {
      setError('Could not stop remembering the devices. Try again.')
    } finally {
      setPending(false)
    }
  }

  const copy = target.length ? forgetCopy(target) : null

  return (
    <>
      <DataGridWorkspace
        sectionTitle='Remembered devices'
        search={{
          value: searchDraft,
          applied: search,
          locallyByDefault: true,
          scope: 'rememberedDevices',
          placeholder: 'Search remembered devices',
          items: searchItems,
          onChange: setSearchDraft,
          onSubmit: setSearch
        }}
        disabled={loading || unavailable}
        notice={
          unavailable ? (
            <Notice
              tone='warning'
              title='Remembered devices unavailable'
              description='Rebroid could not list remembered devices. Refresh to try again.'
            />
          ) : null
        }
        selection={{
          count: selected.length,
          actions: (
            <Button
              type='button'
              size='sm'
              variant='danger-ghost'
              disabled={pending || selected.length === 0}
              onClick={() => ask(selected)}
            >
              <IconShieldOff className='size-4' />
              Stop remembering ({selected.length})
            </Button>
          )
        }}
      >
        <DataGrid
          loading={loading ? { rowCount: 2 } : false}
          columns={columns}
          data={sorted}
          focusRow={focusRow}
          getRowId={device => device.id}
          unfilteredCount={devices.length}
          sorting={sorting}
          onSortingChange={updater =>
            setSorting(current => (typeof updater === 'function' ? updater(current) : updater))
          }
          selection={{
            disabled: loading || pending,
            selectAllLimit: maxForgottenAtOnce,
            selectedIds,
            onSelectedIdsChange: setSelectedIds
          }}
          minWidth='48rem'
          emptyState={
            <DataGridEmptyState
              artwork='external-devices'
              title='No remembered devices'
              description='Devices appear here when someone verifies them and chooses to remember them.'
            />
          }
          rowQuickAction={({ original: device }) => (
            <RowActionButton
              label={`Stop remembering ${device.name}`}
              disabled={pending}
              onClick={() => ask([device])}
            >
              <IconShieldOff className='size-4' />
            </RowActionButton>
          )}
          rowContextMenu={({ original: device }) => (
            <>
              {selectedIds.has(device.id) && selected.length > 1 ? (
                <ContextMenuItem
                  variant='danger'
                  disabled={pending}
                  onSelect={() => ask(selected)}
                >
                  <IconShieldOff className='size-4' />
                  Stop remembering selected ({selected.length})
                </ContextMenuItem>
              ) : null}
              <ContextMenuItem
                variant='danger'
                disabled={pending}
                onSelect={() => ask([device])}
              >
                <IconShieldOff className='size-4' />
                Stop remembering
              </ContextMenuItem>
            </>
          )}
        />
      </DataGridWorkspace>
      <ConfirmMutationDialog
        open={copy !== null}
        title={copy?.title}
        description={copy?.description}
        confirmLabel={copy?.confirmLabel ?? 'Stop remembering'}
        pendingLabel='Forgetting…'
        pending={pending}
        error={error}
        onOpenChange={open => {
          if (!open && !pending) {
            setTarget([])
            setError('')
          }
        }}
        onConfirm={() => void forget()}
      >
        {target.length > 1 ? (
          <ul
            aria-label='Devices to forget'
            className='scrollbar-thin grid max-h-48 gap-1 overflow-y-auto rounded-control border border-surface-border/60 p-2 text-sm'
          >
            {target.map(device => (
              <li
                key={device.id}
                className='flex min-w-0 items-center justify-between gap-3 px-1'
              >
                <span className='truncate'>{device.name}</span>
                <span className='shrink-0 truncate text-xs text-foreground-muted'>{ownerName(ownerNames, device)}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </ConfirmMutationDialog>
    </>
  )
}
