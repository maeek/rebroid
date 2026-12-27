import { type ReactNode } from 'react'
import { IconPlayerPlayFilled, IconToggleLeft, IconToggleRight, IconTrash } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { machineFilter } from '@/shared/model/workflows/workflow-machine'
import { pagePath, withHash } from '@/shared/navigation/path'
import { DataGridWorkspace, type DataGridPageLayout } from '@/shared/ui/data-grid/data-grid-workspace'
import { AutomationGridFilterControls, automationGridFilterSummary } from '../shared/automation-grid-filter-controls'
import { allFilterValue } from '../shared/grid-query-utils'
import { WorkflowListRefresh } from '../shared/workflow-list-refresh'
import type {
  AutomationTriggersGridPage,
  AutomationTriggersGridQuery,
  WorkflowMachine
} from '@/shared/contracts/automation'

export const AutomationTriggersToolbar = ({
  renderPage,
  machines,
  tags,
  triggersPage,
  gridQuery,
  search,
  selectedCount,
  pending,
  disabled,
  onSearchChange,
  onSearchSubmit,
  onUpdateGrid,
  onDelete,
  onDisable,
  onEnable,
  onRun,
  children
}: {
  renderPage: DataGridPageLayout
  machines: WorkflowMachine[]
  tags: string[]
  triggersPage: AutomationTriggersGridPage
  gridQuery: AutomationTriggersGridQuery
  search: string
  selectedCount: number
  pending?: 'enable' | 'disable' | 'run' | 'delete' | null
  disabled?: boolean
  onSearchChange: (search: string) => void
  onSearchSubmit: (value: string) => void
  onUpdateGrid: (patch: Partial<AutomationTriggersGridQuery>) => void
  onDelete: () => void
  onDisable: () => void
  onEnable: () => void
  /** Runs the selected schedules now; left out when the account cannot run them. */
  onRun?: () => void
  children: ReactNode
}) => {
  const t = useTranslations('automationTriggers.toolbar')
  const tTable = useTranslations('automationTriggers.table')
  const tFilters = useTranslations('automationWorkflows.filters')
  return (
    <DataGridWorkspace
      renderPage={renderPage}
      search={{
        applied: gridQuery.q ?? '',
        value: search,
        placeholder: t('searchPlaceholder'),
        scope: 'schedules',
        items: () =>
          triggersPage.items.map(schedule => ({
            key: schedule.id,
            title: schedule.name,
            detail: schedule.description || t('searchDetail'),
            href: withHash(
              pagePath('/automations/workflows/[id]', { id: schedule.automationId }),
              `schedule-${schedule.id}`
            )
          })),
        onChange: onSearchChange,
        onSubmit: onSearchSubmit
      }}
      filter={{
        active: automationGridFilterSummary(tFilters, { machines, gridQuery, onUpdateGrid }),
        onReset: () =>
          onUpdateGrid({
            tag: undefined,
            ...machineFilter(),
            enabled: undefined,
            status: undefined,
            lastRun: undefined,
            page: 1
          }),
        content: (
          <AutomationGridFilterControls
            machines={machines}
            gridQuery={gridQuery}
            onUpdateGrid={onUpdateGrid}
            tags={tags}
          >
            <FormField
              label={tFilters('state')}
              layout='vertical'
            >
              <Select
                value={gridQuery.enabled ?? allFilterValue}
                onValueChange={value =>
                  onUpdateGrid({
                    enabled: value === allFilterValue ? undefined : value,
                    page: 1
                  })
                }
              >
                <SelectTrigger className='w-full'>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={allFilterValue}>{t('anyState')}</SelectItem>
                  <SelectItem value='true'>{tFilters('enabled')}</SelectItem>
                  <SelectItem value='false'>{tFilters('disabled')}</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
          </AutomationGridFilterControls>
        )
      }}
      selection={{
        count: selectedCount,
        bulkActions: [
          {
            id: 'enable',
            icon: IconToggleRight,
            label: t('enable'),
            menuLabel: tTable('enableSelected', { count: selectedCount }),
            disabled,
            pending: pending === 'enable',
            pendingLabel: t('enabling'),
            onSelect: onEnable
          },
          {
            id: 'disable',
            icon: IconToggleLeft,
            label: t('disable'),
            menuLabel: tTable('disableSelected', { count: selectedCount }),
            disabled,
            pending: pending === 'disable',
            pendingLabel: t('disabling'),
            onSelect: onDisable
          },
          ...(onRun
            ? [
                {
                  id: 'run',
                  icon: IconPlayerPlayFilled,
                  label: t('runNow'),
                  menuLabel: tTable('runSelected', { count: selectedCount }),
                  disabled,
                  pending: pending === 'run',
                  pendingLabel: t('starting'),
                  onSelect: onRun
                }
              ]
            : []),
          {
            id: 'delete',
            icon: IconTrash,
            label: t('delete'),
            menuLabel: tTable('deleteSelected', { count: selectedCount }),
            tone: 'danger',
            disabled,
            onSelect: onDelete
          }
        ]
      }}
      disabled={disabled}
      refresh={
        <WorkflowListRefresh
          label={t('refresh')}
          version={triggersPage}
          disabled={disabled}
        />
      }
    >
      {children}
    </DataGridWorkspace>
  )
}
