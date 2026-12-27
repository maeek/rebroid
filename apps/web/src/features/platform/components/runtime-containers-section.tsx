'use client'

import { useMemo } from 'react'
import { IconPlayerPlayFilled, IconPlayerStopFilled, IconTrash } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { Notice } from '@/components/ui/notice'
import { RowActionButton } from '@/components/ui/row-actions'
import { Section } from '@/components/ui/section'
import { Visible } from '@/components/ui/visible'
import { containerResourceHref } from '@/shared/model/container-resource-href'
import { isContainerRunning } from '@/shared/model/platform/container-state'
import { dockerRowId, withHostName } from '@/shared/model/platform/docker-host'
import { parsePlatformInventorySort } from '@/shared/model/platform-inventory-sort'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useResourceGridController } from '@/shared/ui/data-grid/use-resource-grid-controller'
import { ContainerActionDialog } from '../details/runtime-container-detail/container-action-dialog'
import { useRuntimeContainerActions } from '../hooks/use-runtime-container-actions'
import { RuntimeInventoryEmptyState, PlatformResourceScopeFilter } from './platform-resource-scope-filter'
import { ContainerMenu } from './runtime-container-menu'
import {
  buildContainersGridHref,
  canStartPlatformContainer,
  selectVisibleOrphanedContainerIds
} from './runtime-containers-section-model'
import { createContainerColumns } from './runtime-containers-table-parts'
import { RuntimeContainerFilters } from './runtime-grid-filter-controls'
import { createInventoryFilters, hostFilterLabel } from './runtime-grid-query-utils'
import { UnavailableHostsNotice } from './unavailable-hosts-notice'
import type { PlatformContainersGridResult, PlatformContainersGridQuery } from '@/shared/contracts/platform'

export const RuntimeContainersSection = ({
  containersGrid,
  gridQuery
}: {
  containersGrid: PlatformContainersGridResult
  gridQuery: PlatformContainersGridQuery
}) => {
  const t = useTranslations('platform')
  const rows = useMemo(
    () => containersGrid.items.map(container => ({ id: dockerRowId(container) })),
    [containersGrid.items]
  )
  const {
    search,
    setSearch,
    query,
    isNavigating,
    selectedIds,
    setSelectedIds,
    sorting,
    pushGridParams,
    onSearch,
    onSortingChange,
    deselectItems,
    refresh
  } = useResourceGridController({
    items: rows,
    gridQuery,
    parseSort: sort => parsePlatformInventorySort('containers', sort),
    buildHref: buildContainersGridHref
  })
  const selectedContainers = containersGrid.items.filter(container => selectedIds.has(dockerRowId(container)))
  const {
    pendingAction,
    askContainerAction,
    dismissContainerAction,
    forceRemove,
    setForceRemove,
    pendingBulkAction,
    setPendingBulkAction,
    busyId,
    runContainerAction,
    startContainer,
    bulkTargets,
    runBulkContainerAction
  } = useRuntimeContainerActions({ selectedContainers, deselectItems, refresh })
  const pendingBulkCount = pendingBulkAction ? bulkTargets[pendingBulkAction].length : 0

  const selectVisibleOrphaned = () => {
    setSelectedIds(selectVisibleOrphanedContainerIds(containersGrid.items, selectedIds))
  }

  const ownership = query.ownership ?? 'managed'
  // A column that repeats the active filter on every row says nothing: hide it while that filter is set.
  const stateFiltered = Boolean(gridQuery.state)
  const showHost = containersGrid.hosts.length > 1
  const columns = useMemo(
    () => createContainerColumns(t, { showManaged: ownership !== 'managed', showState: !stateFiltered, showHost }),
    [t, ownership, stateFiltered, showHost]
  )
  const { add, activeFilters, resetFilters } = createInventoryFilters<PlatformContainersGridQuery>(pushGridParams)
  add('host', t('filters.host'), hostFilterLabel(containersGrid, gridQuery.host), undefined)
  add(
    'state',
    t('filters.containers.state'),
    gridQuery.state ? t('containers.state', { state: gridQuery.state }) : undefined,
    undefined
  )
  add(
    'application',
    t('filters.containers.application'),
    gridQuery.application
      ? (containersGrid.facets.applicationNames?.[gridQuery.application] ?? gridQuery.application)
      : undefined,
    undefined
  )
  add('image', t('filters.containers.image'), gridQuery.image || undefined, undefined)
  add('network', t('filters.containers.network'), gridQuery.network || undefined, undefined)

  return (
    <>
      <Section
        surface='plain'
        contentClassName='gap-4'
      >
        <UnavailableHostsNotice
          resource='containers'
          hosts={containersGrid.unavailableHosts}
        />
        <Visible when={containersGrid.orphanedCount > 0}>
          <Notice
            tone='danger'
            title={t('containers.orphanedNotice', { count: containersGrid.orphanedCount })}
            actions={
              <Button
                type='button'
                variant='danger'
                disabled={busyId === 'bulk'}
                onClick={selectVisibleOrphaned}
              >
                {t('containers.selectOrphaned')}
              </Button>
            }
          />
        </Visible>

        <DataGridWorkspace
          search={{
            value: search,
            applied: gridQuery.q ?? '',
            scope: 'containers',
            placeholder: t('inventory.search.containers'),
            items: () =>
              containersGrid.items.map(container => ({
                key: dockerRowId(container),
                title: container.names[0] ?? container.shortId,
                detail: withHostName(containersGrid, container, container.image),
                keywords: [container.id, ...container.names].join(' '),
                href: containerResourceHref(container)
              })),
            onChange: setSearch,
            onSubmit: onSearch
          }}
          filter={{
            content: (
              <RuntimeContainerFilters
                page={containersGrid}
                query={query}
                onUpdate={pushGridParams}
              />
            ),
            title: t('filters.containers.title'),
            description: t('filters.containers.description'),
            active: activeFilters,
            onReset: resetFilters
          }}
          selection={{
            count: selectedContainers.length,
            actions: (
              <>
                <Button
                  type='button'
                  variant='ghost'
                  disabled={busyId === 'bulk' || bulkTargets.start.length === 0}
                  onClick={() => void runBulkContainerAction('start')}
                >
                  {t('containers.startSelected')}
                </Button>
                <Button
                  type='button'
                  variant='ghost'
                  disabled={busyId === 'bulk' || bulkTargets.stop.length === 0}
                  onClick={() => setPendingBulkAction('stop')}
                >
                  {t('containers.stopSelected')}
                </Button>
                <Button
                  type='button'
                  variant='danger-ghost'
                  disabled={busyId === 'bulk' || bulkTargets.remove.length === 0}
                  onClick={() => setPendingBulkAction('remove')}
                >
                  {t('inventory.removeSelected')}
                </Button>
              </>
            )
          }}
          updating={isNavigating}
          actions={
            <PlatformResourceScopeFilter
              value={ownership}
              onValueChange={next => pushGridParams({ ownership: next })}
            />
          }
        >
          <DataGrid
            columns={columns}
            data={containersGrid.items}
            virtualized={{
              fillPage: true,
              label: t('inventory.gridLabel.containers'),
              resetKey: JSON.stringify(gridQuery)
            }}
            getRowId={dockerRowId}
            rowQuickAction={row => {
              const rowBusy = busyId === dockerRowId(row.original) || busyId === 'bulk'
              if (isContainerRunning(row.original)) {
                return (
                  <RowActionButton
                    label={t('containers.stopContainer')}
                    disabled={rowBusy}
                    onClick={() => askContainerAction('stop', row.original)}
                  >
                    <IconPlayerStopFilled className='size-4' />
                  </RowActionButton>
                )
              }
              if (canStartPlatformContainer(row.original)) {
                return (
                  <RowActionButton
                    label={t('containers.startContainer')}
                    disabled={rowBusy}
                    onClick={() => void startContainer(row.original)}
                  >
                    <IconPlayerPlayFilled className='size-4' />
                  </RowActionButton>
                )
              }
              return null
            }}
            sorting={sorting}
            onSortingChange={onSortingChange}
            selection={{
              selectAllLimit: 100,
              selectedIds,
              onSelectedIdsChange: setSelectedIds
            }}
            emptyState={
              <RuntimeInventoryEmptyState
                resource='containers'
                ownership={gridQuery.ownership}
                grid={containersGrid}
                host={gridQuery.host}
                onShowAll={() => pushGridParams({ ownership: 'all' })}
                onShowAllHosts={() => pushGridParams({ host: undefined })}
              />
            }
            rowContextMenu={row => {
              const hasBulkSelection = selectedIds.has(dockerRowId(row.original)) && selectedContainers.length > 1
              return (
                <>
                  {hasBulkSelection ? (
                    <>
                      <ContextMenuItem
                        disabled={busyId === 'bulk' || bulkTargets.start.length === 0}
                        onSelect={() => void runBulkContainerAction('start')}
                      >
                        <IconPlayerPlayFilled className='size-4' />
                        {t('containers.startSelectedCount', { count: bulkTargets.start.length })}
                      </ContextMenuItem>
                      <ContextMenuItem
                        disabled={busyId === 'bulk' || bulkTargets.stop.length === 0}
                        onSelect={() => setPendingBulkAction('stop')}
                      >
                        <IconPlayerStopFilled className='size-4' />
                        {t('containers.stopSelectedCount', { count: bulkTargets.stop.length })}
                      </ContextMenuItem>
                      <ContextMenuItem
                        variant='danger'
                        disabled={busyId === 'bulk' || bulkTargets.remove.length === 0}
                        onSelect={() => setPendingBulkAction('remove')}
                      >
                        <IconTrash className='size-4' />
                        {t('inventory.removeSelectedCount', { count: bulkTargets.remove.length })}
                      </ContextMenuItem>
                      <ContextMenuSeparator />
                    </>
                  ) : null}
                  <ContainerMenu
                    container={row.original}
                    busy={busyId !== null}
                    onStart={() => void startContainer(row.original)}
                    onAction={action => askContainerAction(action, row.original)}
                  />
                </>
              )
            }}
          />
        </DataGridWorkspace>
      </Section>

      <ContainerActionDialog
        action={pendingAction?.type ?? null}
        name={
          pendingAction
            ? withHostName(
                containersGrid,
                pendingAction.container,
                pendingAction.container.names[0] ?? pendingAction.container.shortId
              )
            : ''
        }
        pending={Boolean(pendingAction && busyId === dockerRowId(pendingAction.container))}
        forceRemove={forceRemove}
        onForceRemoveChange={setForceRemove}
        onConfirm={() => void runContainerAction()}
        onClose={dismissContainerAction}
      />
      <ConfirmMutationDialog
        open={Boolean(pendingBulkAction)}
        title={t(
          pendingBulkAction === 'stop' ? 'containers.confirm.bulkStopTitle' : 'containers.confirm.bulkRemoveTitle',
          { count: pendingBulkCount }
        )}
        description={
          pendingBulkAction === 'stop'
            ? t('containers.confirm.bulkStopDescription')
            : t('containers.confirm.bulkRemoveDescription')
        }
        tone={pendingBulkAction === 'stop' ? 'warning' : 'danger'}
        confirmLabel={
          pendingBulkAction === 'stop'
            ? t('containers.confirm.bulkStopConfirm')
            : t('containers.confirm.bulkRemoveConfirm')
        }
        pendingLabel={pendingBulkAction === 'stop' ? t('containers.confirm.stopping') : t('inventory.removing')}
        pending={busyId === 'bulk'}
        onOpenChange={open => {
          if (!open) setPendingBulkAction(null)
        }}
        onConfirm={() => {
          if (pendingBulkAction) void runBulkContainerAction(pendingBulkAction)
        }}
      />
    </>
  )
}
