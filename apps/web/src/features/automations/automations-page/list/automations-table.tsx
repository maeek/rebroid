'use client'

import { useMemo, useRef, useState } from 'react'
import { parseAutomationGridSort } from '@rebroid/core/automation/grid-sort'
import { IconCalendarPlus, IconHistory, IconPencil, IconPlayerPlay, IconTrash } from '@tabler/icons-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { ResponsiveDialog } from '@/components/ui/responsive-dialog'
import { RowActionButton } from '@/components/ui/row-actions'
import { useFailureText } from '@/hooks/use-failure-text'
import { deleteAutomationsAction } from '@/server/orchestrator/automations/automation-management-actions'
import {
  machinesByTarget,
  workflowMachineType,
  workflowTargetId,
  workflowTargetKey
} from '@/shared/model/workflows/workflow-machine'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { TargetMachineLink } from '@/shared/ui/automation/workflow-machine'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridTags, DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridPagination } from '@/shared/ui/data-grid/data-grid-pagination'
import { needsRefreshAfterBulk, runBulkAction } from '@/shared/ui/data-grid/run-bulk-action'
import { useResourceGridController } from '@/shared/ui/data-grid/use-resource-grid-controller'
import { ResourceLink } from '@/shared/ui/resource-link'
import { AutomationTags } from '../shared/automation-tag-badge'
import { buildAutomationGridHref } from '../shared/grid-query-utils'
import { WorkflowDevicePicker } from '../shared/run-workflow-on-device'
import { useAutomationGridPages } from '../shared/use-automation-grid-pages'
import { WorkflowRunDetailsLink, WorkflowRunStatus } from '../shared/workflow-run-result'
import { AutomationsTableToolbar } from './automations-table-toolbar'
import type {
  AutomationGridRow,
  AutomationsGridPage,
  AutomationsGridQuery,
  WorkflowMachine
} from '@/shared/contracts/automation'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import type { DataGridPageLayout } from '@/shared/ui/data-grid/data-grid-workspace'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

const scheduledTargets = ({
  targetDeviceIds,
  targetVirtualMachines,
  targetContainers
}: AutomationGridRow): WorkflowTargetRef[] => [
  ...targetDeviceIds.map(id => ({ kind: 'device' as const, id })),
  ...targetVirtualMachines.map(({ hostId, uuid }) => ({ kind: 'virtual-machine' as const, hostId, uuid })),
  ...targetContainers.map(({ name }) => ({ kind: 'container' as const, name }))
]

export function AutomationsTable({
  renderPage,
  machines,
  canRun = false,
  automationsPage,
  gridQuery: committedQuery,
  machineTypes,
  loading = false
}: {
  renderPage: DataGridPageLayout
  loading?: boolean
  canRun?: boolean
  machines: WorkflowMachine[]
  automationsPage: AutomationsGridPage
  gridQuery: AutomationsGridQuery
  machineTypes: readonly WorkflowMachineType[]
}) {
  const t = useTranslations('automationWorkflows.list')
  const typeName = useTranslations('sharedUi.machineType')
  const failureText = useFailureText()
  const router = useRouter()
  const pages = useAutomationGridPages({
    endpoint: '/api/bff/automations/workflows',
    page: automationsPage,
    gridQuery: committedQuery,
    itemLabel: t('itemPlural')
  })
  const grid = useResourceGridController({
    items: pages.rows,
    gridQuery: committedQuery,
    pageSize: automationsPage.pageSize,
    parseSort: sort => parseAutomationGridSort(sort, 'workflows'),
    buildHref: input => buildAutomationGridHref(pagePath('/automations/workflows'), input),
    history: 'push'
  })
  const { selectedIds, selectedItems: selectedAutomations } = grid
  const [pendingDelete, setPendingDelete] = useState<AutomationGridRow | null>(null)
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false)
  const [runTarget, setRunTarget] = useState<AutomationGridRow | null>(null)
  const [runOpen, setRunOpen] = useState(false)
  const chooseDevice = (workflow: AutomationGridRow) => {
    setRunTarget(workflow)
    setRunOpen(true)
  }
  const deleting = useRef(false)
  const [busy, setBusy] = useState(false)
  const machineByTarget = useMemo(() => machinesByTarget(machines), [machines])

  const deleteMany = async (items: AutomationGridRow[]) => {
    if (deleting.current) return
    deleting.current = true
    setBusy(true)
    try {
      const { results, succeededIds: deletedIds } = await runBulkAction(
        failureText,
        items,
        targets => deleteAutomationsAction(targets.map(item => item.id)),
        {
          successTitle: t('deleted', { count: items.length }),
          failureTitle: t('deleteFailed')
        }
      )
      grid.deselectItems(deletedIds)
      setPendingDelete(null)
      setBulkDeleteOpen(false)
      if (needsRefreshAfterBulk(results)) router.refresh()
    } finally {
      deleting.current = false
      setBusy(false)
    }
  }

  const [type, ...otherTypes] = machineTypes
  const showType = otherTypes.length > 0 || pages.rows.some(row => workflowMachineType(row) !== type)
  const columns = useMemo<DataGridColumnDef<AutomationGridRow>[]>(() => {
    const typeOf = (row: AutomationGridRow) => typeName('name', { type: workflowMachineType(row) })
    const typeColumn: DataGridColumnDef<AutomationGridRow> = {
      id: 'type',
      header: t('columns.type'),
      size: 152,
      enableSorting: false,
      meta: { label: t('columns.type'), skeleton: { kind: 'text', width: 'w-20' } },
      cell: ({ row }) => <span className='text-sm text-foreground-muted'>{typeOf(row.original)}</span>
    }
    return [
      {
        id: 'name',
        accessorFn: automation => automation.name,
        header: t('columns.workflow'),
        size: showType ? 232 : 304,
        enableHiding: false,
        meta: {
          label: t('columns.workflow'),
          compactSlot: 'title',
          skeleton: { kind: 'text', width: 'w-3/4' }
        },
        cell: ({ row }) => {
          const href = pagePath('/automations/workflows/[id]', { id: row.original.id })
          return (
            <div className='grid gap-1'>
              <div className='flex items-center gap-2'>
                <ResourceLink
                  href={href}
                  className={`truncate font-medium ${styles.settingsTouchTarget}`}
                >
                  {row.original.name}
                </ResourceLink>
                <AutomationTags tags={row.original.tags} />
              </div>
              {row.original.description ? (
                <span className={`truncate text-xs text-foreground-muted ${styles.settingsWideOnly}`}>
                  {row.original.description}
                </span>
              ) : null}
            </div>
          )
        }
      },
      ...(showType ? [typeColumn] : []),
      {
        id: 'apps',
        header: t('columns.scheduledTargets'),
        size: 160,
        enableSorting: false,
        meta: { label: t('columns.scheduledTargets'), skeleton: { kind: 'text', width: 'w-36' } },
        cell: ({ row }) => {
          const targets = scheduledTargets(row.original)
          if (targets.length === 0) return <span className='text-foreground-muted'>{t('noneScheduled')}</span>
          return (
            <DataGridTags
              max={1}
              items={targets.map(target => ({
                key: workflowTargetKey(target),
                label: machineByTarget.get(workflowTargetKey(target))?.name ?? workflowTargetId(target),
                node: (
                  <TargetMachineLink
                    target={target}
                    machines={machineByTarget}
                    className='truncate text-sm'
                  />
                )
              }))}
            />
          )
        }
      },
      {
        id: 'runStatus',
        header: t('columns.runStatus'),
        size: 128,
        enableSorting: false,
        meta: { label: t('columns.runStatus'), compactSlot: 'status', skeleton: { kind: 'badge' } },
        cell: ({ row }) => <WorkflowRunStatus status={row.original.lastStatus} />
      },
      {
        id: 'lastRunAt',
        accessorFn: automation => automation.lastRunAt ?? '',
        header: t('columns.lastRun'),
        size: 272,
        meta: { label: t('columns.lastRun'), compactSlot: 'sort', skeleton: { kind: 'text', width: 'w-28' } },
        cell: ({ row }) => (
          <div className='flex items-center gap-3'>
            <DataGridTime value={row.original.lastRunAt} />
            <WorkflowRunDetailsLink
              status={row.original.lastStatus}
              error={row.original.lastError}
              workflowId={row.original.id}
              runId={row.original.lastRunId}
            />
          </div>
        )
      },
      {
        id: 'steps',
        header: t('columns.steps'),
        size: 96,
        enableSorting: false,
        meta: { label: t('columns.steps'), compactSlot: 'details', skeleton: { kind: 'text', width: 'w-20' } },
        cell: ({ row }) => (
          <div className='flex items-center gap-3'>
            <span className='text-sm tabular-nums text-foreground-muted'>
              {t('stepCount', { count: row.original.stepCount })}
            </span>
            {showType ? (
              <span className={`text-sm text-foreground-muted ${styles.settingsOnly}`}>{typeOf(row.original)}</span>
            ) : null}
            <div className={styles.settingsOnly}>
              <WorkflowRunDetailsLink
                status={row.original.lastStatus}
                error={row.original.lastError}
                workflowId={row.original.id}
                runId={row.original.lastRunId}
              />
            </div>
          </div>
        )
      }
    ]
  }, [showType, t, machineByTarget, typeName])

  const { q, tag, status, targetDeviceId, lastRun } = committedQuery
  const filtered = Boolean(q || tag || status || targetDeviceId || (lastRun && lastRun !== 'all'))
  const empty = !loading && !filtered && automationsPage.total === 0

  return (
    <>
      <AutomationsTableToolbar
        renderPage={renderPage}
        machines={machines}
        automationsPage={automationsPage}
        gridQuery={grid.query}
        search={grid.search}
        selectedCount={selectedAutomations.length}
        busy={busy || loading}
        onBulkDelete={() => setBulkDeleteOpen(true)}
        onSearchChange={grid.setSearch}
        onSearchSubmit={grid.onSearch}
        onUpdateGrid={grid.pushGridParams}
      >
        {empty ? (
          <DataGridEmptyState
            headingLevel={2}
            artwork='workflow'
            artworkSize='page'
            title={t('emptyTitle')}
            description={t('emptyDescription')}
          />
        ) : (
          <>
            <DataGrid
              fillPage
              loading={loading}
              columns={columns}
              data={pages.rows}
              loadMore={pages.loadMore}
              totalItems={automationsPage.total}
              pageIndex={automationsPage.page - 1}
              pageSize={automationsPage.pageSize}
              getRowId={automation => automation.id}
              sorting={grid.sorting}
              onSortingChange={grid.onSortingChange}
              selection={{
                disabled: busy || loading,
                selectedIds,
                onSelectedIdsChange: grid.setSelectedIds
              }}
              minWidth='60rem'
              rowContextMenu={row => {
                const hasBulkSelection = selectedIds.has(row.original.id) && selectedAutomations.length > 1
                return (
                  <>
                    {hasBulkSelection ? (
                      <>
                        <ContextMenuItem
                          variant='danger'
                          disabled={busy}
                          onSelect={() => setBulkDeleteOpen(true)}
                        >
                          <IconTrash className='size-4' />
                          {t('deleteSelected', { count: selectedAutomations.length })}
                        </ContextMenuItem>
                        <ContextMenuSeparator />
                      </>
                    ) : null}
                    <ContextMenuItem asChild>
                      <Link href={pagePath('/automations/workflows/[id]', { id: row.original.id })}>
                        <IconPencil className='size-4' />
                        {t('open')}
                      </Link>
                    </ContextMenuItem>
                    {canRun && (
                      <ContextMenuItem
                        disabled={busy}
                        onSelect={() => chooseDevice(row.original)}
                      >
                        <IconPlayerPlay className='size-4' />
                        {t('runOnDevice')}
                      </ContextMenuItem>
                    )}
                    <ContextMenuItem
                      disabled={busy}
                      onSelect={() =>
                        router.push(pagePath('/automations/workflows/[id]/runs', { id: row.original.id }))
                      }
                    >
                      <IconHistory className='size-4' />
                      {t('runHistory')}
                    </ContextMenuItem>
                    <ContextMenuItem asChild>
                      <Link
                        href={withQuery(pagePath('/automations/schedules'), { create: '1', workflow: row.original.id })}
                      >
                        <IconCalendarPlus className='size-4' />
                        {t('schedule')}
                      </Link>
                    </ContextMenuItem>
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      variant='danger'
                      disabled={busy}
                      onSelect={() => setPendingDelete(row.original)}
                    >
                      <IconTrash className='size-4' />
                      {t('delete')}
                    </ContextMenuItem>
                  </>
                )
              }}
              rowQuickAction={({ original }) =>
                canRun ? (
                  <RowActionButton
                    label={t('runOnDeviceFor', { name: original.name })}
                    disabled={busy || loading}
                    onClick={() => chooseDevice(original)}
                  >
                    <IconPlayerPlay className='size-4' />
                  </RowActionButton>
                ) : (
                  <RowActionButton
                    asChild
                    label={t('runHistoryFor', { name: original.name })}
                  >
                    <Link href={pagePath('/automations/workflows/[id]/runs', { id: original.id })}>
                      <IconHistory className='size-4' />
                    </Link>
                  </RowActionButton>
                )
              }
            />
            {pages.loadMore ? null : (
              <DataGridPagination
                loading={loading}
                itemLabels={{ singular: t('itemSingular'), plural: t('itemPlural') }}
                totalItems={automationsPage.total}
                pageIndex={automationsPage.page - 1}
                pageSize={automationsPage.pageSize}
                onPageIndexChange={grid.onPageIndexChange}
                onPrefetchPage={grid.prefetchPage}
              />
            )}
          </>
        )}
      </AutomationsTableToolbar>

      <ResponsiveDialog
        open={runOpen}
        onOpenChange={setRunOpen}
        onOpenChangeComplete={open => {
          if (!open) setRunTarget(null)
        }}
      >
        {runTarget && (
          <WorkflowDevicePicker
            workflow={runTarget}
            close={() => setRunOpen(false)}
          />
        )}
      </ResponsiveDialog>
      <ConfirmMutationDialog
        open={Boolean(pendingDelete)}
        title={pendingDelete ? t('deleteTitle', { name: pendingDelete.name }) : t('deleteTitleFallback')}
        description={t('deleteDescription')}
        confirmLabel={t('deleteConfirm')}
        pendingLabel={t('deleting')}
        pending={busy}
        onOpenChange={open => !open && setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) void deleteMany([pendingDelete])
        }}
      />
      <ConfirmMutationDialog
        open={bulkDeleteOpen}
        title={t('bulkDeleteTitle', { count: selectedAutomations.length })}
        description={t('bulkDeleteDescription')}
        confirmLabel={t('bulkDeleteConfirm')}
        pendingLabel={t('deleting')}
        pending={busy}
        onOpenChange={open => !open && setBulkDeleteOpen(false)}
        onConfirm={() => {
          void deleteMany(selectedAutomations)
        }}
      />
    </>
  )
}
