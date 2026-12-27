'use client'

import { useMemo } from 'react'
import { IconPlayerPlayFilled, IconPlayerStopFilled, IconTrash } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { Notice } from '@/components/ui/notice'
import { RowActionButton } from '@/components/ui/row-actions'
import { Visible } from '@/components/ui/visible'
import { containerResourceHref } from '@/shared/model/container-resource-href'
import { isContainerRunning } from '@/shared/model/platform/container-state'
import { dockerRowId, withHostName } from '@/shared/model/platform/docker-host'
import { ContainerActionDialog } from '../details/runtime-container-detail/container-action-dialog'
import { useRuntimeContainerActions } from '../hooks/use-runtime-container-actions'
import { useRuntimeInventory } from '../hooks/use-runtime-inventory'
import { ContainerMenu } from './runtime-container-menu'
import {
  buildContainersGridHref,
  canStartPlatformContainer,
  selectVisibleOrphanedContainerIds
} from './runtime-containers-section-model'
import { createContainerColumns } from './runtime-containers-table-parts'
import { RuntimeContainerFilters } from './runtime-grid-filter-controls'
import { RuntimeInventoryGrid } from './runtime-inventory-grid'
import type { PlatformContainersGridResult, PlatformContainersGridQuery } from '@/shared/contracts/platform'

export const RuntimeContainersSection = ({
  grid,
  gridQuery
}: {
  grid: PlatformContainersGridResult
  gridQuery: PlatformContainersGridQuery
}) => {
  const t = useTranslations('platform')
  const inventory = useRuntimeInventory({
    resource: 'containers',
    grid,
    gridQuery,
    filters: [
      {
        id: 'state',
        label: t('filters.containers.state'),
        value: gridQuery.state ? t('containers.state', { state: gridQuery.state }) : undefined
      },
      {
        id: 'application',
        label: t('filters.containers.application'),
        value: gridQuery.application
          ? (grid.facets.applicationNames?.[gridQuery.application] ?? gridQuery.application)
          : undefined
      },
      { id: 'image', label: t('filters.containers.image'), value: gridQuery.image || undefined },
      { id: 'network', label: t('filters.containers.network'), value: gridQuery.network || undefined }
    ],
    buildHref: buildContainersGridHref,
    rowId: dockerRowId
  })
  const {
    selected: selectedContainers,
    selectedIds,
    setSelectedIds,
    ownership,
    showHost,
    deselectItems,
    refresh
  } = inventory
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
    setSelectedIds(selectVisibleOrphanedContainerIds(grid.items, selectedIds))
  }

  // A column that repeats the active filter on every row says nothing: hide it while that filter is set.
  const stateFiltered = Boolean(gridQuery.state)
  const columns = useMemo(
    () => createContainerColumns(t, { showManaged: ownership !== 'managed', showState: !stateFiltered, showHost }),
    [t, ownership, stateFiltered, showHost]
  )

  return (
    <>
      <RuntimeInventoryGrid
        inventory={inventory}
        columns={columns}
        filters={
          <RuntimeContainerFilters
            page={grid}
            query={inventory.query}
            onUpdate={inventory.pushGridParams}
          />
        }
        describe={container => ({
          title: container.names[0] ?? container.shortId,
          detail: container.image,
          keywords: [container.id, ...container.names].join(' '),
          href: containerResourceHref(container)
        })}
        bulkActions={[
          {
            id: 'start',
            icon: IconPlayerPlayFilled,
            label: t('containers.startSelected'),
            menuLabel: t('containers.startSelectedCount', { count: bulkTargets.start.length }),
            disabled: busyId === 'bulk' || bulkTargets.start.length === 0,
            onSelect: () => void runBulkContainerAction('start')
          },
          {
            id: 'stop',
            icon: IconPlayerStopFilled,
            label: t('containers.stopSelected'),
            menuLabel: t('containers.stopSelectedCount', { count: bulkTargets.stop.length }),
            disabled: busyId === 'bulk' || bulkTargets.stop.length === 0,
            onSelect: () => setPendingBulkAction('stop')
          },
          {
            id: 'remove',
            icon: IconTrash,
            label: t('inventory.removeSelected'),
            menuLabel: t('inventory.removeSelectedCount', { count: bulkTargets.remove.length }),
            tone: 'danger',
            disabled: busyId === 'bulk' || bulkTargets.remove.length === 0,
            onSelect: () => setPendingBulkAction('remove')
          }
        ]}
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
        rowContextMenu={row => (
          <ContainerMenu
            container={row.original}
            busy={busyId !== null}
            onStart={() => void startContainer(row.original)}
            onAction={action => askContainerAction(action, row.original)}
          />
        )}
      >
        <Visible when={grid.orphanedCount > 0}>
          <Notice
            tone='danger'
            title={t('containers.orphanedNotice', { count: grid.orphanedCount })}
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
      </RuntimeInventoryGrid>

      <ContainerActionDialog
        action={pendingAction?.type ?? null}
        name={
          pendingAction
            ? withHostName(
                grid,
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
