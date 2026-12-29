'use client'

import { useMemo } from 'react'
import {
  IconCircleArrowUp,
  IconPlayerPlayFilled,
  IconPlayerStopFilled,
  IconRefresh,
  IconTrash
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { Notice } from '@/components/ui/notice'
import { RowActionButton } from '@/components/ui/row-actions'
import { Visible } from '@/components/ui/visible'
import { containerResourceHref } from '@/shared/model/container-resource-href'
import { isContainerRunning } from '@/shared/model/platform/container-state'
import { containerProject } from '@/shared/model/platform/container-status'
import { dockerRowId, withHostName } from '@/shared/model/platform/docker-host'
import { shortImageReference } from '@/shared/model/runtime-image/image-display-name'
import { DuplicateContainerDialog } from '../details/container-edit/duplicate-container-dialog'
import { ContainerActionDialog } from '../details/runtime-container-detail/container-action-dialog'
import { RenameContainerDialog } from '../details/runtime-container-detail/rename-container-dialog'
import { useContainerUpdates } from '../hooks/use-container-updates'
import { useRuntimeContainerActions } from '../hooks/use-runtime-container-actions'
import { useRuntimeInventory } from '../hooks/use-runtime-inventory'
import { ContainerUpdatesContext } from './container-update-status'
import { RuntimeContainerDetails } from './runtime-container-details'
import { ContainerMenu } from './runtime-container-menu'
import {
  buildContainersGridHref,
  canStartPlatformContainer,
  selectVisibleOrphanedContainerIds
} from './runtime-containers-section-model'
import { createContainerColumns } from './runtime-containers-table-parts'
import { RuntimeContainerFilters } from './runtime-grid-filter-controls'
import { RuntimeImagePullList } from './runtime-image-pull-list'
import { RuntimeInventoryGrid } from './runtime-inventory-grid'
import { useRuntimeImagePulls } from './use-runtime-image-pull'
import type { InventoryList } from '../hooks/use-inventory-page'
import type { PlatformContainersGridResult, PlatformContainersGridQuery } from '@/shared/contracts/platform'

/** The texts of the actions on a selection that a person confirms first. */
const bulkConfirmations = {
  stop: {
    title: 'bulkStopTitle',
    description: 'bulkStopDescription',
    confirm: 'bulkStopConfirm',
    pending: 'containers.confirm.stopping',
    tone: 'warning'
  },
  restart: {
    title: 'bulkRestartTitle',
    description: 'bulkRestartDescription',
    confirm: 'bulkRestartConfirm',
    pending: 'containers.confirm.restarting',
    tone: 'warning'
  },
  update: {
    title: 'bulkUpdateTitle',
    description: 'bulkUpdateDescription',
    confirm: 'bulkUpdateConfirm',
    pending: 'containers.updates.starting',
    tone: 'warning'
  },
  remove: {
    title: 'bulkRemoveTitle',
    description: 'bulkRemoveDescription',
    confirm: 'bulkRemoveConfirm',
    pending: 'inventory.removing',
    tone: 'danger'
  }
} as const

export const RuntimeContainersSection = (
  list: InventoryList<PlatformContainersGridResult, PlatformContainersGridQuery>
) => {
  const { grid, gridQuery } = list
  const t = useTranslations('platform')
  const inventory = useRuntimeInventory({
    ...list,
    resource: 'containers',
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
      { id: 'project', label: t('filters.containers.project'), value: gridQuery.project || undefined },
      {
        id: 'image',
        label: t('filters.containers.image'),
        value: gridQuery.image ? shortImageReference(gridQuery.image) : undefined
      },
      { id: 'network', label: t('filters.containers.network'), value: gridQuery.network || undefined },
      {
        id: 'update',
        label: t('filters.containers.update'),
        value: gridQuery.update
          ? t(`images.updates.${gridQuery.update === 'unchecked' ? 'notChecked' : gridQuery.update}`)
          : undefined
      }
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
  const updates = useContainerUpdates(refresh)
  const { phases } = updates
  const pulls = useRuntimeImagePulls(refresh)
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
    runInstantAction,
    renaming,
    renameContainer,
    closeRename,
    duplicating,
    duplicateContainer,
    closeDuplicate,
    bulkTargets,
    runBulkContainerAction
  } = useRuntimeContainerActions({ selectedContainers, deselectItems, refresh, startUpdates: updates.start })
  const bulkText = bulkConfirmations[pendingBulkAction === 'start' ? 'remove' : (pendingBulkAction ?? 'remove')]
  const pendingBulkCount = pendingBulkAction ? bulkTargets[pendingBulkAction].length : 0

  const selectVisibleOrphaned = () => {
    setSelectedIds(selectVisibleOrphanedContainerIds(grid.items, selectedIds))
  }

  // Sorted by project, the list shows each project as a group.
  const byProject = inventory.sorting[0]?.id === 'project'
  const columns = useMemo(
    () => createContainerColumns(t, { showManaged: ownership !== 'managed', showHost }),
    [t, ownership, showHost]
  )

  return (
    <ContainerUpdatesContext
      value={{
        phases,
        busy: busyId !== null,
        onUpdate: container => askContainerAction('update', container),
        pullPhases: pulls.phases,
        onPull: (hostId, image) => void pulls.pull({ registry: 'from-reference', image, hostId })
      }}
    >
      <RuntimeInventoryGrid
        inventory={inventory}
        columns={columns}
        getRowGroupLabel={byProject ? container => containerProject(container) ?? t('containers.noProject') : undefined}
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
          keywords: [container.id, ...container.names, containerProject(container)].join(' '),
          href: containerResourceHref(container)
        })}
        details={container => <RuntimeContainerDetails container={container} />}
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
            id: 'restart',
            icon: IconRefresh,
            label: t('containers.restartSelected'),
            menuLabel: t('containers.restartSelectedCount', { count: bulkTargets.restart.length }),
            disabled: busyId === 'bulk' || bulkTargets.restart.length === 0,
            onSelect: () => setPendingBulkAction('restart')
          },
          {
            id: 'update',
            icon: IconCircleArrowUp,
            label: t('containers.updates.updateSelected'),
            menuLabel: t('containers.updates.updateSelectedCount', { count: bulkTargets.update.length }),
            disabled: busyId === 'bulk' || bulkTargets.update.length === 0,
            onSelect: () => setPendingBulkAction('update')
          },
          {
            id: 'remove',
            icon: IconTrash,
            label: t('containers.removeSelected'),
            menuLabel: t('inventory.removeSelectedCount', { count: bulkTargets.remove.length }),
            tone: 'danger',
            disabled: busyId === 'bulk' || bulkTargets.remove.length === 0,
            onSelect: () => setPendingBulkAction('remove')
          }
        ]}
        rowQuickAction={row => {
          const rowId = dockerRowId(row.original)
          const rowBusy = busyId === rowId || busyId === 'bulk' || phases.has(rowId)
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
                onClick={() => void runInstantAction('start', row.original)}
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
            busy={busyId !== null || phases.has(dockerRowId(row.original))}
            onInstantAction={action => void runInstantAction(action, row.original)}
            onRename={() => renameContainer(row.original)}
            onDuplicate={() => duplicateContainer(row.original)}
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
                disabled={busyId === 'bulk' || list.outdated}
                onClick={selectVisibleOrphaned}
              >
                {t('containers.selectOrphaned')}
              </Button>
            }
          />
        </Visible>
        <RuntimeImagePullList
          pulls={pulls}
          hosts={grid.hosts}
        />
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
      <RenameContainerDialog
        target={renaming}
        onClose={closeRename}
        onRenamed={refresh}
      />
      <DuplicateContainerDialog
        target={duplicating}
        onClose={closeDuplicate}
        onCreated={refresh}
      />
      <ConfirmMutationDialog
        open={Boolean(pendingBulkAction)}
        title={t(`containers.confirm.${bulkText.title}`, { count: pendingBulkCount })}
        description={t(`containers.confirm.${bulkText.description}`)}
        tone={bulkText.tone}
        confirmLabel={t(`containers.confirm.${bulkText.confirm}`)}
        pendingLabel={t(bulkText.pending)}
        pending={busyId === 'bulk'}
        onOpenChange={open => {
          if (!open) setPendingBulkAction(null)
        }}
        onConfirm={() => {
          if (pendingBulkAction) void runBulkContainerAction(pendingBulkAction)
        }}
      />
    </ContainerUpdatesContext>
  )
}
