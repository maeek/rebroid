import { type ReactNode } from 'react'
import { IconTrash } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { pagePath } from '@/shared/navigation/path'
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
        active: automationGridFilterSummary(tFilters, { applications, gridQuery, onUpdateGrid }),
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
