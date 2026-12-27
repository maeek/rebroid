'use client'

import { useMemo, useState } from 'react'
import { IconShieldOff } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { Notice } from '@/components/ui/notice'
import { RowActionButton } from '@/components/ui/row-actions'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { useValueChange } from '@/hooks/use-value-change'
import { forgetRememberedExternalDevicesAction } from '@/server/orchestrator/external-devices/broker-actions'
import { ActionResultError } from '@/shared/actions/action-result'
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
  const t = useTranslations('settingsCasting.remembered')
  const tCasting = useTranslations('settingsCasting')
  const failureText = useFailureText()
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
        header: t('columns.device'),
        size: 220,
        enableHiding: false,
        meta: {
          compactSlot: 'title',
          mobile: 'title',
          label: t('columns.device'),
          skeleton: { kind: 'text', width: 'w-32' }
        },
        cell: ({ row }) => <span className='truncate font-medium'>{row.original.name}</span>
      },
      {
        id: 'owner',
        accessorFn: device => ownerName(ownerNames, device),
        header: t('columns.owner'),
        size: 180,
        meta: { mobile: 'subtitle', label: t('columns.owner'), skeleton: { kind: 'text', width: 'w-24' } },
        cell: ({ row }) => <span className='truncate'>{ownerName(ownerNames, row.original)}</span>
      },
      {
        id: 'transport',
        accessorFn: device => transportLabel[device.transport],
        header: t('columns.connection'),
        size: 110,
        meta: { mobile: 'trailing', label: t('columns.connection'), skeleton: { kind: 'text', width: 'w-10' } },
        cell: ({ row }) => transportLabel[row.original.transport]
      },
      {
        id: 'until',
        accessorFn: device => device.rememberedUntil ?? '',
        header: t('columns.rememberedUntil'),
        size: 170,
        meta: {
          kind: 'time',
          compactSlot: 'details',
          showCompactLabel: true,
          label: t('columns.rememberedUntil'),
          skeleton: { kind: 'text', width: 'w-20' }
        },
        cell: ({ row }) =>
          row.original.rememberedUntil ? (
            <DataGridTime value={row.original.rememberedUntil} />
          ) : (
            <span className='text-foreground-muted'>{t('untilForgotten')}</span>
          )
      },
      {
        id: 'workflows',
        accessorFn: device => (device.unattendedConnect ? t('allowed') : t('notAllowed')),
        header: t('columns.workflows'),
        size: 170,
        enableSorting: false,
        meta: { compactSlot: 'details', showCompactLabel: true, label: t('columns.workflows') },
        cell: ({ row }) =>
          row.original.unattendedConnect ? (
            t('allowed')
          ) : (
            <span className='text-foreground-muted'>{t('notAllowed')}</span>
          )
      }
    ],
    [ownerNames, t]
  )

  const ask = (devicesToForget: ExternalDevice[]) => {
    if (pending || !devicesToForget.length) return
    setError('')
    setTarget(devicesToForget)
  }

  const forget = async () => {
    if (pending || !target.length) return
    if (target.length > maxForgottenAtOnce) {
      setError(t('tooMany', { max: maxForgottenAtOnce }))
      return
    }
    setPending(true)
    setError('')
    try {
      const result = await forgetRememberedExternalDevicesAction({ ids: target.map(device => device.id) })
      if (!result.ok) {
        const failure = failureText.describe(new ActionResultError(result.error))
        setError(
          tCasting('failureWithReference', {
            message: failure.detail ?? failure.title ?? '',
            requestId: result.requestId
          })
        )
        return
      }
      // A device missing from the result was removed meanwhile, so it is not remembered either.
      const forgotten = new Set(target.map(device => device.id))
      setDevices(current => current.filter(device => !forgotten.has(device.id)))
      deselect(forgotten)
      toast({
        variant: 'success',
        title:
          target.length === 1
            ? t('forgottenOne', { name: target[0].name })
            : t('forgottenMany', { count: target.length }),
        description: t('forgottenDescription')
      })
      setTarget([])
    } catch {
      setError(t('forgetFailed'))
    } finally {
      setPending(false)
    }
  }

  const copy = target.length
    ? {
        title:
          target.length === 1
            ? t('confirmTitleOne', { name: target[0].name })
            : t('confirmTitleMany', { count: target.length }),
        description: t('confirmDescription', { count: target.length }),
        confirmLabel: target.length === 1 ? t('stop') : t('confirmLabelMany', { count: target.length })
      }
    : null

  return (
    <>
      <DataGridWorkspace
        sectionTitle={t('title')}
        search={{
          value: searchDraft,
          applied: search,
          locallyByDefault: true,
          scope: 'rememberedDevices',
          placeholder: t('searchPlaceholder'),
          items: searchItems,
          onChange: setSearchDraft,
          onSubmit: setSearch
        }}
        disabled={loading || unavailable}
        notice={
          unavailable ? (
            <Notice
              tone='warning'
              title={t('unavailableTitle')}
              description={t('unavailableDescription')}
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
              {t('stopSelected', { count: selected.length })}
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
              title={t('emptyTitle')}
              description={t('emptyDescription')}
            />
          }
          rowQuickAction={({ original: device }) => (
            <RowActionButton
              label={t('stopDevice', { name: device.name })}
              disabled={pending}
              onClick={() => ask([device])}
            >
              <IconShieldOff className='size-4' />
            </RowActionButton>
          )}
          rowContextMenu={({ original: device }) => (
            <>
              {selectedIds.has(device.id) && selected.length > 1 ? (
                <>
                  <ContextMenuItem
                    variant='danger'
                    disabled={pending}
                    onSelect={() => ask(selected)}
                  >
                    <IconShieldOff className='size-4' />
                    {t('stopSelectedMenu', { count: selected.length })}
                  </ContextMenuItem>
                  <ContextMenuSeparator />
                </>
              ) : null}
              <ContextMenuItem
                variant='danger'
                disabled={pending}
                onSelect={() => ask([device])}
              >
                <IconShieldOff className='size-4' />
                {t('stop')}
              </ContextMenuItem>
            </>
          )}
        />
      </DataGridWorkspace>
      <ConfirmMutationDialog
        open={copy !== null}
        title={copy?.title}
        description={copy?.description}
        confirmLabel={copy?.confirmLabel ?? t('stop')}
        pendingLabel={t('forgetting')}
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
            aria-label={t('listLabel')}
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
