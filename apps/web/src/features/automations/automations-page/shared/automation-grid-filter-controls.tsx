import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { machinesByTarget, workflowTargetId, workflowTargetKey } from '@/shared/model/workflows/workflow-machine'
import { DataGridFilterSelect, dataGridFilterValueOptions } from '@/shared/ui/data-grid/data-grid-filter-select'
import { allFilterValue } from './grid-query-utils'
import type { AutomationTriggersGridQuery, WorkflowMachine } from '@/shared/contracts/automation'
import type { DataGridFilterEntry } from '@/shared/ui/data-grid/data-grid-workspace'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'

export type AutomationFiltersTranslator = ReturnType<typeof useTranslations<'automationWorkflows.filters'>>

type FilterProps = {
  machines: WorkflowMachine[]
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

/** The machine a list is filtered by. An id without a host is a device's. */
const targetOf = ({ targetDeviceId, targetHostId }: AutomationTriggersGridQuery): WorkflowTargetRef | null => {
  if (!targetDeviceId) return null
  return targetHostId
    ? { kind: 'virtual-machine', hostId: targetHostId, uuid: targetDeviceId }
    : { kind: 'device', id: targetDeviceId }
}

export const noTarget = { targetDeviceId: undefined, targetHostId: undefined }

const targetFilter = (machine: WorkflowMachine) => ({
  targetDeviceId: machine.id,
  targetHostId: machine.kind === 'virtual-machine' ? machine.hostId : undefined
})

export const automationGridFilterSummary = (
  t: AutomationFiltersTranslator,
  { machines, gridQuery, onUpdateGrid }: FilterProps
) => {
  const entries: DataGridFilterEntry[] = []
  const add = (key: 'tag' | 'enabled' | 'status' | 'lastRun', label: string, value = gridQuery[key]) => {
    if (value) entries.push({ id: key, label, value, onRemove: () => onUpdateGrid({ [key]: undefined, page: 1 }) })
  }
  add('tag', t('tag'))
  const target = targetOf(gridQuery)
  if (target) {
    const machine = machinesByTarget(machines).get(workflowTargetKey(target))
    entries.push({
      id: 'target',
      label: t('target'),
      value: machine?.name ?? workflowTargetId(target),
      onRemove: () => onUpdateGrid({ ...noTarget, page: 1 })
    })
  }
  if (gridQuery.enabled) add('enabled', t('state'), gridQuery.enabled === 'true' ? t('enabled') : t('disabled'))
  if (gridQuery.status) add('status', t('status'), lastResultLabel(t, gridQuery.status))
  if (gridQuery.lastRun !== allFilterValue) add('lastRun', t('lastRun'), lastRunLabel(t, gridQuery.lastRun))
  return entries
}

export const AutomationGridFilterControls = ({
  machines,
  gridQuery,
  onUpdateGrid,
  tags,
  children
}: FilterProps & { tags: string[]; children?: ReactNode }) => {
  const t = useTranslations('automationWorkflows.filters')
  const target = targetOf(gridQuery)
  const targetKey = target ? workflowTargetKey(target) : allFilterValue
  const byTarget = machinesByTarget(machines)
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
        label={t('targetMachine')}
        layout='vertical'
      >
        <SingleSelectCombobox
          value={targetKey}
          onValueChange={nextValue => {
            if (nextValue === targetKey) return
            const machine = byTarget.get(nextValue)
            onUpdateGrid({ ...(machine ? targetFilter(machine) : noTarget), page: 1 })
          }}
          options={[
            { value: allFilterValue, label: t('allTargets') },
            ...(target && !byTarget.has(targetKey)
              ? [{ value: targetKey, label: workflowTargetId(target), description: gridQuery.targetHostId }]
              : []),
            ...Array.from(byTarget, ([value, machine]) => ({
              value,
              label: machine.name,
              description: machine.kind === 'virtual-machine' ? (machine.hostName ?? machine.hostId) : machine.id,
              keywords: [machine.id]
            }))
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
