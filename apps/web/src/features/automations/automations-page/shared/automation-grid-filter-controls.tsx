import type { ReactNode } from 'react'
import { FormField } from '@/components/ui/form-field'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { DataGridFilterSelect, dataGridFilterValueOptions } from '@/shared/ui/data-grid/data-grid-filter-select'
import { allFilterValue } from './grid-query-utils'
import type { ApplicationName } from '@/shared/contracts/application'
import type { AutomationTriggersGridQuery } from '@/shared/contracts/automation'
import type { DataGridFilterEntry } from '@/shared/ui/data-grid/data-grid-workspace'

type FilterProps = {
  applications: ApplicationName[]
  gridQuery: AutomationTriggersGridQuery
  onUpdateGrid: (patch: Partial<AutomationTriggersGridQuery>) => void
}

export const automationGridFilterSummary = ({ applications, gridQuery, onUpdateGrid }: FilterProps) => {
  const entries: DataGridFilterEntry[] = []
  const add = (
    key: 'tag' | 'targetDeviceId' | 'enabled' | 'status' | 'lastRun',
    label: string,
    value = gridQuery[key]
  ) => {
    if (value)
      entries.push({
        id: key === 'targetDeviceId' ? 'target' : key,
        label,
        value,
        onRemove: () => onUpdateGrid({ [key]: undefined, page: 1 })
      })
  }
  add('tag', 'Tag')
  add(
    'targetDeviceId',
    'Target',
    applications.find(app => app.id === gridQuery.targetDeviceId)?.name ?? gridQuery.targetDeviceId
  )
  if (gridQuery.enabled) add('enabled', 'State', gridQuery.enabled === 'true' ? 'Enabled' : 'Disabled')
  add('status', 'Status')
  if (gridQuery.lastRun !== allFilterValue) add('lastRun', 'Last run')
  return entries
}

export const AutomationGridFilterControls = ({
  applications,
  gridQuery,
  onUpdateGrid,
  tags,
  children
}: FilterProps & { tags: string[]; children?: ReactNode }) => (
  <>
    <DataGridFilterSelect
      label='Tag'
      value={gridQuery.tag ?? ''}
      onChange={nextValue => onUpdateGrid({ tag: nextValue || undefined, page: 1 })}
      allLabel='All tags'
      allValue=''
      placeholder='All tags'
      options={dataGridFilterValueOptions(tags)}
    />
    <FormField
      label='Target device'
      layout='vertical'
    >
      <SingleSelectCombobox
        value={gridQuery.targetDeviceId ?? allFilterValue}
        onValueChange={nextValue =>
          onUpdateGrid({ targetDeviceId: nextValue === allFilterValue ? undefined : nextValue, page: 1 })
        }
        options={[
          { value: allFilterValue, label: 'All targets' },
          ...applications.map(app => ({ value: app.id, label: app.name, description: app.id }))
        ]}
        placeholder='Search targets'
      />
    </FormField>
    {children}
    <DataGridFilterSelect
      label='Last result'
      value={gridQuery.status ?? allFilterValue}
      onChange={nextValue => onUpdateGrid({ status: nextValue === allFilterValue ? undefined : nextValue, page: 1 })}
      allLabel='Any result'
      placeholder='Status'
      options={[
        { value: 'never_run', label: 'Never run' },
        { value: 'running', label: 'Running' },
        { value: 'success', label: 'Success' },
        { value: 'failed', label: 'Failed' }
      ]}
    />
    <DataGridFilterSelect
      label='Last run'
      value={gridQuery.lastRun ?? allFilterValue}
      onChange={nextValue => onUpdateGrid({ lastRun: nextValue === allFilterValue ? undefined : nextValue, page: 1 })}
      allLabel='Any run'
      placeholder='Last run'
      options={[
        { value: 'never', label: 'Never run' },
        { value: '7d', label: 'Last 7 days' },
        { value: '30d', label: 'Last 30 days' },
        { value: '90d', label: 'Last 90 days' }
      ]}
    />
  </>
)
