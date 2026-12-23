import { type ReactNode } from 'react'
import { IconTrash } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { machineFilter } from '@/shared/model/workflows/workflow-machine'
import { pagePath } from '@/shared/navigation/path'
import { DataGridWorkspace, type DataGridPageLayout } from '@/shared/ui/data-grid/data-grid-workspace'
import { AutomationGridFilterControls, automationGridFilterSummary } from '../shared/automation-grid-filter-controls'
import { WorkflowListRefresh } from '../shared/workflow-list-refresh'
import type { AutomationsGridPage, AutomationsGridQuery, WorkflowMachine } from '@/shared/contracts/automation'

export const AutomationsTableToolbar = ({
  renderPage,
  machines,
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
  machines: WorkflowMachine[]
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
}) => {
  const t = useTranslations('automationWorkflows')
  const tFilters = useTranslations('automationWorkflows.filters')
  return (
    <DataGridWorkspace
      renderPage={renderPage}
      search={{
        applied: gridQuery.q ?? '',
        value: search,
        placeholder: t('list.searchPlaceholder'),
        scope: 'workflows',
        items: () =>
          automationsPage.items.map(workflow => ({
            key: workflow.id,
            title: workflow.name,
            detail: workflow.description || t('list.searchDetail'),
            keywords: workflow.id,
            href: pagePath('/automations/workflows/[id]', { id: workflow.id })
          })),
        onChange: onSearchChange,
        onSubmit: onSearchSubmit
      }}
      filter={{
        active: automationGridFilterSummary(tFilters, { machines, gridQuery, onUpdateGrid }),
        onReset: () =>
          onUpdateGrid({ tag: undefined, ...machineFilter(), status: undefined, lastRun: undefined, page: 1 }),
        content: (
          <AutomationGridFilterControls
            machines={machines}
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
            {t('list.delete')}
          </Button>
        )
      }}
      disabled={busy}
      refresh={
        <WorkflowListRefresh
          label={t('list.refresh')}
          version={automationsPage}
          disabled={busy}
        />
      }
    >
      {children}
    </DataGridWorkspace>
  )
}
