import { useTranslations } from 'next-intl'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { auditActionLabel, auditValueLabel } from '@/shared/model/audit-event-presentation'
import { useActivityController, useActivityData } from '../activity-context'
import { allActivityFilterValue, dateInputValue } from '../activity-format'
import { useAuditMessages } from '../use-audit-messages'
import { ActivityFilterField } from './activity-filter-field'

export const ActivityFilterPanel = () => {
  const t = useTranslations('settingsActivity.filter')
  const audit = useAuditMessages()
  const { facets } = useActivityData()
  const controller = useActivityController()
  const update = (key: 'actor' | 'resourceType' | 'category' | 'action' | 'outcome', value: string) =>
    controller.setFilterValue(key, value === allActivityFilterValue ? undefined : value)

  return (
    <div className='grid gap-5'>
      <ActivityFilterField label={t('actor')}>
        <SingleSelectCombobox
          value={controller.localFilters.actor ?? allActivityFilterValue}
          onValueChange={value => update('actor', value)}
          options={[
            { value: allActivityFilterValue, label: t('allActors') },
            ...facets.actors.map(actor => ({ value: actor.id, label: actor.label }))
          ]}
          placeholder={t('searchActors')}
        />
      </ActivityFilterField>
      <ActivityFilterField label={t('resourceType')}>
        <Select
          value={controller.localFilters.resourceType ?? allActivityFilterValue}
          onValueChange={value => update('resourceType', value)}
        >
          <SelectTrigger className='w-full'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={allActivityFilterValue}>{t('allResources')}</SelectItem>
            {facets.resourceTypes.map(value => (
              <SelectItem
                key={value}
                value={value}
              >
                {auditValueLabel(value, audit)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </ActivityFilterField>
      <ActivityFilterField label={t('category')}>
        <Select
          value={controller.localFilters.category ?? allActivityFilterValue}
          onValueChange={value => update('category', value)}
        >
          <SelectTrigger className='w-full'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={allActivityFilterValue}>{t('allCategories')}</SelectItem>
            {facets.categories.map(value => (
              <SelectItem
                key={value}
                value={value}
              >
                {auditValueLabel(value, audit)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </ActivityFilterField>
      <ActivityFilterField label={t('action')}>
        <SingleSelectCombobox
          value={controller.localFilters.action ?? allActivityFilterValue}
          onValueChange={value => update('action', value)}
          options={[
            { value: allActivityFilterValue, label: t('allActions') },
            ...facets.actions.map(value => ({ value, label: auditActionLabel(value, audit), description: value }))
          ]}
          placeholder={t('searchActions')}
        />
      </ActivityFilterField>
      <ActivityFilterField label={t('outcome')}>
        <Select
          value={controller.localFilters.outcome ?? allActivityFilterValue}
          onValueChange={value => update('outcome', value)}
        >
          <SelectTrigger className='w-full'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={allActivityFilterValue}>{t('allOutcomes')}</SelectItem>
            <SelectItem value='success'>{auditValueLabel('success', audit)}</SelectItem>
            <SelectItem value='failure'>{auditValueLabel('failure', audit)}</SelectItem>
          </SelectContent>
        </Select>
      </ActivityFilterField>
      <div className='grid gap-x-form-column gap-y-3 sm:grid-cols-2 lg:grid-cols-1'>
        <ActivityFilterField label={t('from')}>
          <Input
            type='date'
            value={dateInputValue(controller.localFilters.from)}
            onChange={event => controller.setFilterValue('from', event.target.value || undefined)}
          />
        </ActivityFilterField>
        <ActivityFilterField label={t('to')}>
          <Input
            type='date'
            value={dateInputValue(controller.localFilters.to)}
            onChange={event => controller.setFilterValue('to', event.target.value || undefined)}
          />
        </ActivityFilterField>
      </div>
    </div>
  )
}
