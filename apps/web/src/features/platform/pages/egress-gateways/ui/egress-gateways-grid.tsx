'use client'

import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react'
import { IconInfoCircle, IconLink, IconPencil, IconPlugConnected, IconRefresh, IconTrash } from '@tabler/icons-react'
import { useLocale, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { RowActionButton } from '@/components/ui/row-actions'
import { Section } from '@/components/ui/section'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmpty, DataGridStatus, DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { skippedDeleteTitle, skippedTestTitle } from '../egress-gateway-bulk-actions'
import { egressStatePresentation, exitLocationText } from '../egress-gateway-text'
import { BulkEgressGatewaysDialog } from './bulk-egress-gateways-dialog'
import type { EgressGatewayBulkActions } from '../use-egress-gateway-bulk-actions'
import type { EgressGateway } from '@/shared/contracts/egress-gateways'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import type { SortingState } from '@tanstack/react-table'

const stateRank: Record<EgressGateway['state'], number> = {
  'setup-required': 0,
  failed: 1,
  'tunnel-down': 2,
  'container-stopped': 3,
  reconnecting: 4,
  connected: 5
}

const sortGateways = (gateways: EgressGateway[], sorting: SortingState) => {
  const active = sorting.length ? sorting : [{ id: 'name', desc: false }]
  return gateways.toSorted((left, right) => {
    for (const { id, desc } of active) {
      let result = 0
      if (id === 'name') result = left.name.localeCompare(right.name)
      if (id === 'container') result = left.containerName.localeCompare(right.containerName)
      if (id === 'state') result = stateRank[left.state] - stateRank[right.state]
      if (id === 'devices') result = left.deviceCount - right.deviceCount
      if (result) return desc ? -result : result
    }
    return left.id.localeCompare(right.id)
  })
}

const GatewayState = ({ gateway, testing }: { gateway: EgressGateway; testing: boolean }) => {
  const t = useTranslations('platformEgressGateways')
  if (testing) return <DataGridStatus pulse>{t('actions.testing')}</DataGridStatus>
  const state = egressStatePresentation(t, gateway.state)
  return (
    <DataGridStatus
      tone={state.tone}
      pulse={gateway.state === 'reconnecting'}
      title={gateway.stateReason ?? state.description}
    >
      {state.label}
    </DataGridStatus>
  )
}

/** What is happening and what to do next, cut to one line; the details dialog has all of it. */
const StateReason = ({ gateway }: { gateway: EgressGateway }) =>
  gateway.stateReason ? (
    <span className='block truncate text-foreground-muted'>{gateway.stateReason}</span>
  ) : (
    <DataGridEmpty />
  )

const ExitLocation = ({ gateway }: { gateway: EgressGateway }) => {
  const t = useTranslations('platformEgressGateways')
  const locale = useLocale()
  const label = exitLocationText(gateway.lastExitIp, gateway.lastExitCountry, locale)
  if (!label) return <span className='text-foreground-muted'>{t('grid.notTested')}</span>
  return (
    <span className='grid min-w-0'>
      <span className='truncate tabular-nums'>{label}</span>
      <DataGridTime
        value={gateway.lastTestedAt}
        className='text-xs'
      />
    </span>
  )
}

/** The page's row selection; the page runs the bulk actions on it. */
export type EgressGatewaySelection = {
  selectedIds: Set<string>
  setSelectedIds: Dispatch<SetStateAction<Set<string>>>
  deselect: (ids: ReadonlySet<string>) => void
}

export const EgressGatewaysGrid = ({
  gateways,
  loading = false,
  available,
  canAdd = false,
  selection,
  bulk,
  onAdd,
  onOpen,
  onEdit,
  onAttach,
  onRebuild,
  onDelete
}: {
  gateways: EgressGateway[]
  loading?: boolean
  /** Whether the host can route egress traffic; Test, Rebuild and Attach need it. */
  available: boolean
  /** Whether the host can route, so the empty state offers to add the first gateway. */
  canAdd?: boolean
  selection: EgressGatewaySelection
  /** Bulk actions and every running test, single or bulk. */
  bulk: EgressGatewayBulkActions
  onAdd?: () => void
  /** Opens the gateway's details: its state, why, and what to do next. */
  onOpen: (gateway: EgressGateway) => void
  onEdit: (gateway: EgressGateway) => void
  /** Attaches a VPN container that Docker refused while its tunnel was up. */
  onAttach: (gateway: EgressGateway) => void
  onRebuild: (gateway: EgressGateway) => void
  onDelete: (gateway: EgressGateway) => void
}) => {
  const t = useTranslations('platformEgressGateways')
  const locale = useLocale()
  const [sorting, setSorting] = useState<SortingState>([{ id: 'name', desc: false }])
  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch] = useState('')
  const { rows, searchItems, focusRow } = useLocalGridSearch(
    gateways,
    search,
    gateway => ({ key: gateway.id, title: gateway.name, detail: gateway.containerName }),
    () => {
      setSearchDraft('')
      setSearch('')
    }
  )
  const sorted = useMemo(() => sortGateways(rows, sorting), [rows, sorting])
  const { selectedIds, setSelectedIds, deselect } = selection
  const selected = sorted.filter(gateway => selectedIds.has(gateway.id))
  const bulkBusy = bulk.pending !== null
  const { testingIds } = bulk
  const canTestRow = (gateway: EgressGateway) => available && !bulk.isTesting(gateway.id) && !bulk.isTouched(gateway.id)
  // Selection belongs to the page, so drop every selected row the search hides, including one renamed out of it:
  // bulk actions never reach a row you cannot see.
  useEffect(() => {
    const listed = new Set(rows.map(gateway => gateway.id))
    const hidden = [...selectedIds].filter(id => !listed.has(id))
    if (hidden.length > 0) deselect(new Set(hidden))
  }, [rows, selectedIds, deselect])
  const testSkipped = skippedTestTitle(t, selected.length - bulk.testable.length)
  const deleteSkipped = skippedDeleteTitle(t, selected.length - bulk.deletable.length)

  const columns = useMemo<DataGridColumnDef<EgressGateway>[]>(
    () => [
      {
        id: 'name',
        accessorFn: gateway => gateway.name,
        header: t('grid.columns.gateway'),
        size: 180,
        enableHiding: false,
        meta: {
          compactSlot: 'title',
          mobile: 'title',
          label: t('grid.columns.gateway'),
          skeleton: { kind: 'text', width: 'w-32' }
        },
        cell: ({ row }) => <span className='truncate font-medium'>{row.original.name}</span>
      },
      {
        id: 'container',
        accessorFn: gateway => gateway.containerName,
        header: t('grid.columns.container'),
        size: 190,
        meta: { mobile: 'subtitle', label: t('grid.columns.container'), skeleton: { kind: 'text', width: 'w-28' } },
        cell: ({ row }) => <span className='truncate font-mono text-xs'>{row.original.containerName}</span>
      },
      {
        id: 'state',
        accessorFn: gateway => egressStatePresentation(t, gateway.state).label,
        header: t('grid.columns.state'),
        size: 150,
        meta: {
          kind: 'status',
          compactSlot: 'status',
          mobile: 'trailing',
          label: t('grid.columns.state'),
          skeleton: { kind: 'badge' }
        },
        cell: ({ row }) => (
          <GatewayState
            gateway={row.original}
            testing={testingIds.has(row.original.id)}
          />
        )
      },
      {
        id: 'reason',
        accessorFn: gateway => gateway.stateReason ?? '',
        header: t('grid.columns.details'),
        size: 280,
        enableSorting: false,
        meta: { mobile: 'subtitle', label: t('grid.columns.details'), skeleton: { kind: 'text', width: 'w-48' } },
        cell: ({ row }) => <StateReason gateway={row.original} />
      },
      {
        id: 'exit',
        accessorFn: gateway => exitLocationText(gateway.lastExitIp, gateway.lastExitCountry, locale) ?? '',
        header: t('grid.columns.lastExitIp'),
        size: 180,
        enableSorting: false,
        meta: { mobile: 'subtitle', label: t('grid.columns.lastExitIp'), skeleton: { kind: 'stacked' } },
        cell: ({ row }) => <ExitLocation gateway={row.original} />
      },
      {
        id: 'devices',
        accessorFn: gateway => gateway.deviceCount,
        header: t('grid.columns.devices'),
        size: 90,
        meta: { kind: 'number', label: t('grid.columns.devices'), skeleton: { kind: 'text', width: 'w-6' } },
        cell: ({ row }) => row.original.deviceCount
      }
    ],
    [t, locale, testingIds]
  )

  return (
    <Section
      surface='plain'
      aria-label={t('grid.label')}
    >
      <DataGridWorkspace
        search={{
          value: searchDraft,
          applied: search,
          scope: 'gateways',
          placeholder: t('grid.searchPlaceholder'),
          items: searchItems,
          onChange: setSearchDraft,
          onSubmit: setSearch
        }}
        disabled={loading}
        selection={{
          count: selected.length,
          actions: (
            <>
              <Button
                type='button'
                size='sm'
                variant='ghost'
                disabled={bulk.testSelectedBlocked || bulk.testable.length === 0}
                title={testSkipped}
                onClick={() => void bulk.testSelected()}
              >
                <IconPlugConnected className='size-4' />
                {t('grid.test')}
              </Button>
              <Button
                type='button'
                size='sm'
                variant='ghost'
                disabled={bulkBusy || bulk.rebuildable.length === 0}
                onClick={bulk.askRebuild}
              >
                <IconRefresh className='size-4' />
                {t('grid.rebuild')}
              </Button>
              <Button
                type='button'
                size='sm'
                variant='danger-ghost'
                disabled={bulkBusy || bulk.deletable.length === 0}
                title={deleteSkipped}
                onClick={bulk.askDelete}
              >
                <IconTrash className='size-4' />
                {t('grid.delete')}
              </Button>
            </>
          )
        }}
      >
        <DataGrid
          loading={loading}
          columns={columns}
          data={sorted}
          fillPage
          focusRow={focusRow}
          getRowId={gateway => gateway.id}
          selection={{ disabled: loading, selectedIds, onSelectedIdsChange: setSelectedIds }}
          sorting={sorting}
          onSortingChange={updater =>
            setSorting(current => (typeof updater === 'function' ? updater(current) : updater))
          }
          minWidth='60rem'
          rowActivation={{ getLabel: gateway => t('grid.rowDetails', { name: gateway.name }), onActivate: onOpen }}
          unfilteredCount={gateways.length}
          emptyState={
            <DataGridEmptyState
              artwork='network'
              artworkSize='page'
              title={t('grid.emptyTitle')}
              description={canAdd ? t('grid.emptyCanAdd') : t('grid.emptyCannotAdd')}
              actions={canAdd && onAdd ? [{ label: t('actions.add'), onClick: onAdd }] : undefined}
            />
          }
          rowQuickAction={({ original: gateway }) => (
            <RowActionButton
              label={t('grid.testRow', { name: gateway.name })}
              disabled={!canTestRow(gateway)}
              onClick={() => void bulk.testGateway(gateway)}
            >
              <IconPlugConnected className='size-4' />
            </RowActionButton>
          )}
          rowContextMenu={({ original: gateway }) => (
            <>
              {selectedIds.has(gateway.id) && selected.length > 1 ? (
                <>
                  <ContextMenuItem
                    disabled={bulk.testSelectedBlocked || bulk.testable.length === 0}
                    onSelect={() => void bulk.testSelected()}
                  >
                    <IconPlugConnected className='size-4' />
                    {t('grid.testSelected', { count: bulk.testable.length })}
                  </ContextMenuItem>
                  <ContextMenuItem
                    disabled={bulkBusy || bulk.rebuildable.length === 0}
                    onSelect={bulk.askRebuild}
                  >
                    <IconRefresh className='size-4' />
                    {t('grid.rebuildSelected', { count: bulk.rebuildable.length })}
                  </ContextMenuItem>
                  <ContextMenuItem
                    variant='danger'
                    disabled={bulkBusy || bulk.deletable.length === 0}
                    onSelect={bulk.askDelete}
                  >
                    <IconTrash className='size-4' />
                    {t('grid.deleteSelected', { count: bulk.deletable.length })}
                  </ContextMenuItem>
                  <ContextMenuSeparator />
                </>
              ) : null}
              <ContextMenuItem onSelect={() => onOpen(gateway)}>
                <IconInfoCircle className='size-4' />
                {t('actions.viewDetails')}
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => onEdit(gateway)}>
                <IconPencil className='size-4' />
                {t('actions.editGateway')}
              </ContextMenuItem>
              {available ? null : (
                <ContextMenuItem
                  disabled
                  className='max-w-72'
                >
                  {t('details.attachUnavailable')}
                </ContextMenuItem>
              )}
              <ContextMenuItem
                disabled={!canTestRow(gateway)}
                onSelect={() => void bulk.testGateway(gateway)}
              >
                <IconPlugConnected className='size-4' />
                {t('actions.testConnection')}
              </ContextMenuItem>
              {gateway.problem === 'route-conflict' ? (
                <ContextMenuItem
                  disabled={!available || bulk.isTouched(gateway.id)}
                  onSelect={() => onAttach(gateway)}
                >
                  <IconLink className='size-4' />
                  {t('actions.attachForMe')}
                </ContextMenuItem>
              ) : null}
              <ContextMenuItem
                disabled={!available || bulk.isTouched(gateway.id)}
                onSelect={() => onRebuild(gateway)}
              >
                <IconRefresh className='size-4' />
                {t('actions.rebuildGateway')}
              </ContextMenuItem>
              <ContextMenuSeparator />
              <ContextMenuItem
                variant='danger'
                disabled={bulk.isTouched(gateway.id)}
                onSelect={() => onDelete(gateway)}
              >
                <IconTrash className='size-4' />
                {t('actions.deleteGateway')}
              </ContextMenuItem>
            </>
          )}
        />
      </DataGridWorkspace>
      <BulkEgressGatewaysDialog
        confirmation={bulk.confirmation}
        open={bulk.confirmOpen}
        pending={bulk.pending === 'delete' || bulk.pending === 'rebuild'}
        onConfirm={() => void bulk.confirm()}
        onCancel={bulk.cancel}
        onClosed={bulk.closed}
      />
    </Section>
  )
}
