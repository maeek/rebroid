'use client'

import { useMemo, useState } from 'react'
import { IconShieldOff } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem } from '@/components/ui/context-menu'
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
import { ResourceNameCell } from '@/shared/ui/resource-tile/resource-tile'
import type { ExternalDevice } from '@/shared/contracts/external-device'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

/** The orchestrator forgets at most this many devices in one request. */
const maxForgottenAtOnce = 500

const transportLabel = { usb: 'USB', tcp: 'TCP' } satisfies Record<ExternalDevice['transport'], string>

const ownerName = (owners: ReadonlyMap<string, string>, device: ExternalDevice) =>
  owners.get(device.ownerUserId) ?? device.ownerUserId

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
  const [target, setTarget] = useState<ExternalDevice[]>([])
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const ownerNames = useMemo(() => new Map(owners.map(owner => [owner.id, owner.name])), [owners])
  const { rows, focusRow, search } = useLocalGridSearch(devices, device => ({
    key: device.id,
    title: device.name,
    detail: ownerName(ownerNames, device),
    keywords: `${device.name} ${ownerName(ownerNames, device)} ${transportLabel[device.transport]}`
  }))
  // Select from the rows on screen: a device hidden by search leaves the selection and is never forgotten with it.
  const { selectedIds, setSelectedIds, deselect } = useRowSelection(rows)
  // By name, as the dialog lists them.
  const selected = rows
    .filter(device => selectedIds.has(device.id))
    .toSorted((left, right) => left.name.localeCompare(right.name))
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
          skeleton: { kind: 'text', width: 'w-32', tile: true }
        },
        cell: ({ row }) => (
          <ResourceNameCell
            type='externalDevice'
            name={row.original.name}
          />
        )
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
        // Without an end date a device is remembered longest, so it sorts after every date.
        accessorFn: device => device.rememberedUntil ?? undefined,
        sortUndefined: 1,
        sortDescFirst: false,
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
          ...search,
          locallyByDefault: true,
          scope: 'rememberedDevices',
          placeholder: t('searchPlaceholder')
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
          bulkActions: [
            {
              id: 'stop',
              icon: IconShieldOff,
              label: t('stopSelected', { count: selected.length }),
              menuLabel: t('stopSelectedMenu', { count: selected.length }),
              tone: 'danger',
              disabled: pending || selected.length === 0,
              onSelect: () => ask(selected)
            }
          ]
        }}
      >
        <DataGrid
          loading={loading ? { rowCount: 2 } : false}
          columns={columns}
          data={rows}
          focusRow={focusRow}
          getRowId={device => device.id}
          unfilteredCount={devices.length}
          sorting={[{ id: 'name', desc: false }]}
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
            <ContextMenuItem
              variant='danger'
              disabled={pending}
              onSelect={() => ask([device])}
            >
              <IconShieldOff className='size-4' />
              {t('stop')}
            </ContextMenuItem>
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
