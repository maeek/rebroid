'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { workflowMachineLookup } from '@/shared/model/workflows/workflow-machine'
import { AutomationRunStatusBadge } from '@/shared/ui/automation/automation-run-status-badge'
import { RunMachineLink } from '@/shared/ui/automation/workflow-machine'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useAddressGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { ActiveWorkflowRun } from '@/shared/contracts/active-workflow-run'
import type { WorkflowMachine } from '@/shared/contracts/automation'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

export const ActiveWorkflowRunsGrid = ({
  runs,
  targets,
  loading
}: {
  runs: ActiveWorkflowRun[]
  targets: WorkflowMachine[]
  loading: boolean
}) => {
  const t = useTranslations('automationPages.activeRuns')
  const machines = useMemo(() => workflowMachineLookup(targets), [targets])
  const columns = useMemo<DataGridColumnDef<ActiveWorkflowRun>[]>(
    () => [
      {
        id: 'workflow',
        header: t('columns.workflow'),
        size: 260,
        enableHiding: false,
        meta: { label: t('columns.workflow'), compactSlot: 'title', skeleton: { kind: 'stacked' } },
        cell: ({ row: { original: run } }) => (
          <div className={`grid justify-items-start gap-1 ${styles.settingsStack}`}>
            <ResourceLink
              href={workflowTraceHref(run.automationId, run.id)}
              className='truncate'
            >
              {run.workflowName ?? t('viewRun')}
            </ResourceLink>
            <span className='truncate text-xs text-foreground-muted'>{t('runId', { id: run.id.slice(0, 8) })}</span>
          </div>
        )
      },
      {
        id: 'target',
        header: t('columns.target'),
        size: 200,
        meta: { label: t('columns.target'), compactSlot: 'details', skeleton: { kind: 'text' } },
        cell: ({ row: { original: run } }) => (
          <RunMachineLink
            run={run}
            machines={machines.byKey}
            fallback={t('openMachine')}
          />
        )
      },
      {
        id: 'status',
        header: t('columns.status'),
        size: 136,
        meta: { label: t('columns.status'), compactSlot: 'status', skeleton: { kind: 'badge' } },
        cell: ({ row }) => (
          <AutomationRunStatusBadge
            appearance='dot'
            runId={row.original.id}
            status={row.original.status}
          />
        )
      },
      {
        id: 'createdAt',
        header: t('columns.queuedAt'),
        size: 176,
        meta: { label: t('columns.queuedAt'), compactSlot: 'details', skeleton: { kind: 'text' } },
        cell: ({ row }) => <DataGridTime value={row.original.createdAt} />
      }
    ],
    [machines, t]
  )
  const { rows, search } = useAddressGridSearch(runs, run => {
    const machine = machines.nameOf(run)
    return {
      key: run.id,
      title: run.workflowName ?? t('runId', { id: run.id }),
      detail: t('searchDetail', { target: machine, status: run.status }),
      keywords: [run.workflowName ?? '', run.id, machine].join(' '),
      href: workflowTraceHref(run.automationId, run.id)
    }
  })

  return (
    <DataGridWorkspace
      search={{
        ...search,
        scope: 'activeRuns',
        placeholder: t('search')
      }}
      disabled={loading}
    >
      <DataGrid
        columns={columns}
        data={rows}
        virtualized={{ fillPage: true, label: t('gridLabel'), resetKey: search.applied }}
        getRowId={run => run.id}
        minWidth='44rem'
        loading={loading}
        emptyState={
          <DataGridEmptyState
            artwork='workflow'
            artworkSize='page'
            title={t('emptyTitle')}
            description={t('emptyDescription')}
          />
        }
      />
    </DataGridWorkspace>
  )
}
