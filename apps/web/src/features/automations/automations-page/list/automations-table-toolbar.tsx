import { type ReactNode } from 'react'
import { IconTrash } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { DataGridWorkspace, type DataGridPageLayout } from '@/shared/ui/data-grid/data-grid-workspace'
import { AutomationGridFilterControls, automationGridFilterSummary } from '../shared/automation-grid-filter-controls'
import { WorkflowListRefresh } from '../shared/workflow-list-refresh'
import type { ApplicationName } from '@/shared/contracts/application'
import type { AutomationsGridPage, AutomationsGridQuery } from '@/shared/contracts/automation'

export const AutomationsTableToolbar = ({
  renderPage,
  applications,
  automationsPage,
  gridQuery,
  search,
  selectedCount,
  busy,
  onBulkDelete,
  onSearchChange,
  onSearchSubmit,
  onUpdateGrid,
  children
}: {
  renderPage: DataGridPageLayout
  applications: ApplicationName[]
  automationsPage: AutomationsGridPage
  gridQuery: AutomationsGridQuery
  search: string
  selectedCount: number
  busy: boolean
  onBulkDelete: () => void
  onSearchChange: (search: string) => void
  onSearchSubmit: (value: string) => void
  onUpdateGrid: (patch: Partial<AutomationsGridQuery>) => void
  children: ReactNode
}) => (
  <DataGridWorkspace
    renderPage={renderPage}
    search={{
      applied: gridQuery.q ?? '',
      value: search,
      scope: 'workflows',
      placeholder: 'Search workflows',
      items: () =>
        automationsPage.items.map(workflow => ({
          key: workflow.id,
          title: workflow.name,
          detail: workflow.description || 'Workflow',
          keywords: workflow.id,
          href: '/automations/' + encodeURIComponent(workflow.id)
        })),
      onChange: onSearchChange,
      onSubmit: onSearchSubmit
    }}
    filter={{
      active: automationGridFilterSummary({ applications, gridQuery, onUpdateGrid }),
      onReset: () =>
        onUpdateGrid({ tag: undefined, targetDeviceId: undefined, status: undefined, lastRun: undefined, page: 1 }),
      content: (
        <AutomationGridFilterControls
          applications={applications}
          gridQuery={gridQuery}
          onUpdateGrid={onUpdateGrid}
          tags={automationsPage.facets.tags}
        />
      )
    }}
    selection={{
      count: selectedCount,
      actions: (
        <Button
          size='sm'
          variant='danger-ghost'
          disabled={busy || selectedCount === 0}
          onClick={onBulkDelete}
        >
          <IconTrash className='size-4' />
          Delete
        </Button>
      )
    }}
    disabled={busy}
    refresh={
      <WorkflowListRefresh
        label='Refresh workflows'
        version={automationsPage}
        disabled={busy}
      />
    }
  >
    {children}
  </DataGridWorkspace>
)
