'use client'

import { useMemo, useState } from 'react'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { externalDeviceHref } from '@/shared/model/applications/external-device-links'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { AutomationRunStatusBadge } from '@/shared/ui/automation/automation-run-status-badge'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { ActiveWorkflowRun } from '@/shared/contracts/active-workflow-run'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

export const ActiveWorkflowRunsGrid = ({
  runs,
  targets,
  loading
}: {
  runs: ActiveWorkflowRun[]
  targets: Record<string, string>
  loading: boolean
}) => {
  const [search, setSearch] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const columns = useMemo<DataGridColumnDef<ActiveWorkflowRun>[]>(
    () => [
      {
        id: 'workflow',
        header: 'Workflow run',
        size: 260,
        enableHiding: false,
        meta: { label: 'Workflow run', compactSlot: 'title', skeleton: { kind: 'stacked' } },
        cell: ({ row: { original: run } }) => (
          <div className={`grid justify-items-start gap-1 ${styles.settingsStack}`}>
            <ResourceLink href={workflowTraceHref(run.automationId, run.id)}>
              {run.workflowName ?? 'View run'}
            </ResourceLink>
            <span className='text-xs text-foreground-muted'>Run {run.id.slice(0, 8)}</span>
          </div>
        )
      },
      {
        id: 'target',
        header: 'Target device',
        size: 200,
        meta: { label: 'Target device', compactSlot: 'details', skeleton: { kind: 'text' } },
        cell: ({ row: { original: run } }) => (
          <ResourceLink
            href={
              run.targetKind === 'external'
                ? externalDeviceHref(run.targetDeviceId)
                : appResourceHref(run.targetDeviceId)
            }
          >
            {targets[run.targetDeviceId] ?? 'Open device'}
          </ResourceLink>
        )
      },
      {
        id: 'status',
        header: 'Status',
        size: 136,
        meta: { label: 'Status', compactSlot: 'status', skeleton: { kind: 'badge' } },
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
        header: 'Queued at',
        size: 176,
        meta: { label: 'Queued at', compactSlot: 'details', skeleton: { kind: 'text' } },
        cell: ({ row }) => <DataGridTime value={row.original.createdAt} />
      }
    ],
    [targets]
  )
  const query = appliedSearch.trim().toLowerCase()
  const matches = runs.filter(run =>
    [run.workflowName ?? '', run.id, targets[run.targetDeviceId] ?? run.targetDeviceId].some(value =>
      value.toLowerCase().includes(query)
    )
  )

  return (
    <DataGridWorkspace
      search={{
        value: search,
        applied: appliedSearch,
        scope: 'activeRuns',
        placeholder: 'Search active runs',
        items: () =>
          runs.map(run => ({
            key: run.id,
            title: run.workflowName ?? 'Run ' + run.id,
            detail: [targets[run.targetDeviceId] ?? run.targetDeviceId, run.status].join(' · '),
            keywords: run.id,
            href: workflowTraceHref(run.automationId, run.id)
          })),
        onChange: setSearch,
        onSubmit: setAppliedSearch
      }}
      disabled={loading}
    >
      <DataGrid
        columns={columns}
        data={matches}
        virtualized={{ fillPage: true, label: 'Active workflow runs', resetKey: query }}
        getRowId={run => run.id}
        minWidth='44rem'
        loading={loading}
        emptyState={
          <DataGridEmptyState
            artwork='workflow'
            artworkSize='page'
            title='No active workflow runs'
            description='Queued and running workflows appear here.'
          />
        }
      />
    </DataGridWorkspace>
  )
}
