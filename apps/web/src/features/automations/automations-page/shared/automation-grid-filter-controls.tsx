import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { DataGridFilterSelect, dataGridFilterValueOptions } from '@/shared/ui/data-grid/data-grid-filter-select'
import { allFilterValue } from './grid-query-utils'
import type { ApplicationName } from '@/shared/contracts/application'
import type { AutomationTriggersGridQuery } from '@/shared/contracts/automation'
import type { DataGridFilterEntry } from '@/shared/ui/data-grid/data-grid-workspace'

export type AutomationFiltersTranslator = ReturnType<typeof useTranslations<'automationWorkflows.filters'>>

type FilterProps = {
  applications: ApplicationName[]
  gridQuery: AutomationTriggersGridQuery
  onUpdateGrid: (patch: Partial<AutomationTriggersGridQuery>) => void
}

const lastResultValues = ['never_run', 'running', 'success', 'failed'] as const
const lastRunValues = ['never', '7d', '30d', '90d'] as const

/** The label of a last-result filter value; an unknown value reads as received. */
const lastResultLabel = (t: AutomationFiltersTranslator, value: string) => t('lastResultValue', { value })

/** The label of a last-run filter value; an unknown value reads as received. */
const lastRunLabel = (t: AutomationFiltersTranslator, value: string | undefined) =>
  value ? t('lastRunValue', { value }) : ''

export const automationGridFilterSummary = (
  t: AutomationFiltersTranslator,
  { applications, gridQuery, onUpdateGrid }: FilterProps
) => {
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
  add('tag', t('tag'))
  add(
    'targetDeviceId',
    t('target'),
    applications.find(app => app.id === gridQuery.targetDeviceId)?.name ?? gridQuery.targetDeviceId
  )
  if (gridQuery.enabled) add('enabled', t('state'), gridQuery.enabled === 'true' ? t('enabled') : t('disabled'))
  if (gridQuery.status) add('status', t('status'), lastResultLabel(t, gridQuery.status))
  if (gridQuery.lastRun !== allFilterValue) add('lastRun', t('lastRun'), lastRunLabel(t, gridQuery.lastRun))
  return entries
}

export const AutomationGridFilterControls = ({
  applications,
  gridQuery,
  onUpdateGrid,
  tags,
  children
}: FilterProps & { tags: string[]; children?: ReactNode }) => {
  const t = useTranslations('automationWorkflows.filters')
  return (
    <>
      <DataGridFilterSelect
        label={t('tag')}
        value={gridQuery.tag ?? ''}
        onChange={nextValue => onUpdateGrid({ tag: nextValue || undefined, page: 1 })}
        allLabel={t('allTags')}
        allValue=''
        placeholder={t('allTags')}
        options={dataGridFilterValueOptions(tags)}
      />
      <FormField
        label={t('targetDevice')}
        layout='vertical'
      >
        <SingleSelectCombobox
          value={gridQuery.targetDeviceId ?? allFilterValue}
          onValueChange={nextValue =>
            onUpdateGrid({ targetDeviceId: nextValue === allFilterValue ? undefined : nextValue, page: 1 })
          }
          options={[
            { value: allFilterValue, label: t('allTargets') },
            ...applications.map(app => ({ value: app.id, label: app.name, description: app.id }))
          ]}
          placeholder={t('searchTargets')}
        />
      </FormField>
      {children}
      <DataGridFilterSelect
        label={t('lastResult')}
        value={gridQuery.status ?? allFilterValue}
        onChange={nextValue => onUpdateGrid({ status: nextValue === allFilterValue ? undefined : nextValue, page: 1 })}
        allLabel={t('anyResult')}
        placeholder={t('status')}
        options={lastResultValues.map(value => ({ value, label: lastResultLabel(t, value) }))}
      />
      <DataGridFilterSelect
        label={t('lastRun')}
        value={gridQuery.lastRun ?? allFilterValue}
        onChange={nextValue => onUpdateGrid({ lastRun: nextValue === allFilterValue ? undefined : nextValue, page: 1 })}
        allLabel={t('anyRun')}
        placeholder={t('lastRun')}
        options={lastRunValues.map(value => ({ value, label: lastRunLabel(t, value) }))}
      />
    </>
  )
}
