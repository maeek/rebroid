import { type ReactNode } from 'react'
import { IconPlayerPlayFilled, IconTrash } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { MutationButton } from '@/components/ui/mutation-button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { DataGridWorkspace, type DataGridPageLayout } from '@/shared/ui/data-grid/data-grid-workspace'
import { AutomationGridFilterControls, automationGridFilterSummary } from '../shared/automation-grid-filter-controls'
import { allFilterValue } from '../shared/grid-query-utils'
import { WorkflowListRefresh } from '../shared/workflow-list-refresh'
import type { ApplicationName } from '@/shared/contracts/application'
import type { AutomationTriggersGridPage, AutomationTriggersGridQuery } from '@/shared/contracts/automation'

export const AutomationTriggersToolbar = ({
  renderPage,
  applications,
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
  applications: ApplicationName[]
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
}) => (
  <DataGridWorkspace
    renderPage={renderPage}
    search={{
      applied: gridQuery.q ?? '',
      value: search,
      scope: 'schedules',
      placeholder: 'Search schedules',
      items: () =>
        triggersPage.items.map(schedule => ({
          key: schedule.id,
          title: schedule.name,
          detail: schedule.description || 'Schedule',
          href: `/automations/${encodeURIComponent(schedule.automationId)}#schedule-${encodeURIComponent(schedule.id)}`
        })),
      onChange: onSearchChange,
      onSubmit: onSearchSubmit
    }}
    filter={{
      active: automationGridFilterSummary({ applications, gridQuery, onUpdateGrid }),
      onReset: () =>
        onUpdateGrid({
          tag: undefined,
          targetDeviceId: undefined,
          enabled: undefined,
          status: undefined,
          lastRun: undefined,
          page: 1
        }),
      content: (
        <AutomationGridFilterControls
          applications={applications}
          gridQuery={gridQuery}
          onUpdateGrid={onUpdateGrid}
          tags={tags}
        >
          <FormField
            label='State'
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
                <SelectItem value={allFilterValue}>Any state</SelectItem>
                <SelectItem value='true'>Enabled</SelectItem>
                <SelectItem value='false'>Disabled</SelectItem>
              </SelectContent>
            </Select>
          </FormField>
        </AutomationGridFilterControls>
      )
    }}
    selection={{
      count: selectedCount,
      actions: (
        <>
          <MutationButton
            size='sm'
            variant='ghost'
            disabled={disabled}
            pending={pending === 'enable'}
            pendingLabel='Enabling…'
            onClick={onEnable}
          >
            Enable
          </MutationButton>
          <MutationButton
            size='sm'
            variant='ghost'
            disabled={disabled}
            pending={pending === 'disable'}
            pendingLabel='Disabling…'
            onClick={onDisable}
          >
            Disable
          </MutationButton>
          {onRun ? (
            <MutationButton
              size='sm'
              variant='ghost'
              disabled={disabled}
              pending={pending === 'run'}
              pendingLabel='Starting…'
              onClick={onRun}
            >
              <IconPlayerPlayFilled className='size-4' />
              Run now
            </MutationButton>
          ) : null}
          <Button
            size='sm'
            variant='danger-ghost'
            disabled={disabled}
            onClick={onDelete}
          >
            <IconTrash className='size-4' />
            Delete
          </Button>
        </>
      )
    }}
    disabled={disabled}
    refresh={
      <WorkflowListRefresh
        label='Refresh schedules'
        version={triggersPage}
        disabled={disabled}
      />
    }
  >
    {children}
  </DataGridWorkspace>
)
