'use client'

import { useMemo, useState } from 'react'
import { operatorsForType, unaryOperators } from '@rebroid/core/automation/metadata'
import { IconPlus, IconTrash } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { NumberInput } from '@/components/ui/number-input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { Textarea } from '@/components/ui/textarea'
import { useCatalogLabel } from '@/i18n/catalog'
import { resultsOf } from '../shared/step-results'
import { entriesOf, type ValueSource } from '../shared/step-values'
import { conditionOperatorLabel, literalKind } from '../value-ref/automation-value-ref-utils'
import { AutomationLiteralValueEditor } from './automation-literal-value-editor'
import type { AutomationForEachForm, AutomationRepeatStepForm, AutomationStepForm } from '../../editor/step-form'
import type { AutomationCommandOutput, AutomationConditionOperator } from '@rebroid/core/automation/definition'

const written = 'written'
const mostRounds = 1000

type Filter = NonNullable<AutomationForEachForm['where']>[number]

/** An entry on each line. Entries that no line can hold stay with the YAML. */
const linesOf = (items: readonly unknown[]) =>
  items.every(item => literalKind(item) !== 'null' && typeof item !== 'object') ? items.map(String).join('\n') : null

const fieldsOf = (item: ReturnType<typeof entriesOf>['item']): AutomationCommandOutput[] => {
  if (!item) return []
  return typeof item === 'string' ? [{ key: 'item', label: 'item', type: item, description: '' }] : [...item]
}

/** Which entries a For each goes through: the list, a filter, how many to leave out and how many at most. */
export function ForEachSettings({
  step,
  values,
  titleOf,
  onChange
}: {
  step: AutomationRepeatStepForm
  values: ReadonlyMap<string, ValueSource> | undefined
  titleOf: (step: AutomationStepForm) => string
  onChange: (step: AutomationStepForm) => void
}) {
  const t = useTranslations('automationSteps.forEachSettings')
  const id = step.clientKey
  const settings = step.forEach ?? { items: [] }
  const { items, where = [], skip, limit } = settings
  const patch = (next: Partial<AutomationForEachForm>) => onChange({ ...step, forEach: { ...settings, ...next } })
  const results = useMemo(() => resultsOf(values, titleOf, output => output.type === 'array'), [titleOf, values])
  const options = [
    ...results.map(({ value, step: title, output }) => ({
      value: JSON.stringify(value),
      label: `${title} → ${output.label}`,
      group: t('earlierSteps')
    })),
    { value: written, label: t('enterEntries'), group: t('fixed') }
  ]
  const isWritten = Array.isArray(items)
  const current = isWritten ? written : JSON.stringify(items)
  const entries = entriesOf(items, values ?? new Map())
  const fields = fieldsOf(entries.item)
  const lines = isWritten ? linesOf(items) : null
  const [text, setText] = useState(lines ?? '')
  const changeFilter = (index: number, next: Filter | null) => {
    const filters = next
      ? where.map((filter, position) => (position === index ? next : filter))
      : where.filter((_, position) => position !== index)
    patch({ where: filters.length > 0 ? filters : undefined })
  }
  const numberOf = (input: string, least: number) => {
    const number = Math.round(Number(input))
    return input.trim() && Number.isFinite(number) && number >= least ? number : undefined
  }

  return (
    <div className='grid gap-5'>
      <div
        data-step-field='forEach'
        className='grid gap-3'
      >
        <FormField
          controlId={`${id}-list`}
          label={t('list')}
          layout='vertical'
        >
          <SingleSelectCombobox
            id={`${id}-list`}
            options={options}
            value={isWritten && items.length === 0 && !text ? '' : current}
            placeholder={t('chooseList')}
            onValueChange={choice => {
              const chosen = results.find(({ value }) => JSON.stringify(value) === choice)
              if (chosen) patch({ items: chosen.value, where: undefined })
              else if (!isWritten) patch({ items: [], where: undefined })
            }}
          />
        </FormField>
        {isWritten ? (
          <FormField
            controlId={`${id}-entries`}
            label={t('entries')}
            layout='vertical'
            hint={lines === null ? t('entriesInYaml') : t('entriesHint')}
          >
            <Textarea
              id={`${id}-entries`}
              rows={4}
              value={lines === null ? '' : text}
              disabled={lines === null}
              onChange={event => {
                setText(event.target.value)
                patch({ items: event.target.value.split('\n').filter(line => line.trim()) })
              }}
            />
          </FormField>
        ) : null}
      </div>
      <fieldset className='grid min-w-0 gap-3'>
        <legend className='mb-2 text-sm font-medium'>{t('filter')}</legend>
        {where.map((filter, index) => (
          <FilterRow
            key={index}
            id={`${id}-filter-${index}`}
            filter={filter}
            fields={fields}
            onChange={next => changeFilter(index, next)}
          />
        ))}
        <Button
          type='button'
          variant='secondary'
          size='sm'
          className='w-fit'
          onClick={() =>
            patch({ where: [...where, { key: fields[0]?.key ?? 'item', ...startOf(fields[0]?.type ?? 'string') }] })
          }
        >
          <IconPlus aria-hidden />
          {t('addFilter')}
        </Button>
      </fieldset>
      <div className='grid grid-cols-2 items-start gap-x-form-column gap-y-4'>
        <FormField
          controlId={`${id}-skip`}
          label={t('skip')}
          layout='vertical'
        >
          <NumberInput
            id={`${id}-skip`}
            min={0}
            placeholder='0'
            value={skip ?? ''}
            onChange={event => patch({ skip: numberOf(event.target.value, 1) })}
          />
        </FormField>
        <FormField
          controlId={`${id}-limit`}
          label={t('limit')}
          layout='vertical'
        >
          <NumberInput
            id={`${id}-limit`}
            min={1}
            max={mostRounds}
            placeholder={t('all')}
            value={limit ?? ''}
            onChange={event => {
              const next = numberOf(event.target.value, 1)
              // The run refuses a list with more entries than the step allows, so the limit raises that number.
              onChange({
                ...step,
                maxIterations: Math.max(step.maxIterations, Math.min(next ?? 0, mostRounds)),
                forEach: { ...settings, limit: next }
              })
            }}
          />
        </FormField>
      </div>
      {skip === undefined ? null : <p className='-mt-2 text-xs text-foreground-muted'>{t('skipHint')}</p>}
      {limit === undefined ? (
        <FormField
          controlId={`${id}-most`}
          label={t('most')}
          layout='vertical'
          hint={t('mostHint')}
        >
          <NumberInput
            id={`${id}-most`}
            min={1}
            max={mostRounds}
            value={step.maxIterations}
            onChange={event =>
              onChange({ ...step, maxIterations: Math.min(mostRounds, numberOf(event.target.value, 1) ?? 1) })
            }
          />
        </FormField>
      ) : null}
    </div>
  )
}

const startOf = (type: AutomationCommandOutput['type']): Omit<Filter, 'key'> => {
  const [operator] = operatorsForType(type)
  if (unaryOperators.has(operator)) return { operator }
  return { operator, value: type === 'number' ? 0 : '' }
}

/** One condition on an entry. An entry has to meet them all. */
function FilterRow({
  id,
  filter,
  fields,
  onChange
}: {
  id: string
  filter: Filter
  fields: AutomationCommandOutput[]
  onChange: (next: Filter | null) => void
}) {
  const t = useTranslations('automationSteps.forEachSettings')
  const label = useCatalogLabel()
  const field = fields.find(({ key }) => key === filter.key)
  const operators = operatorsForType(field?.type ?? 'unknown')
  const shown = operators.includes(filter.operator) ? operators : [...operators, filter.operator]
  const known = field || fields.length === 0 ? fields : [{ key: filter.key, label: filter.key }, ...fields]
  return (
    <div className='grid gap-3 rounded-control bg-control/25 p-3'>
      <div className='flex items-end gap-2'>
        <FormField
          controlId={`${id}-field`}
          label={t('field')}
          layout='vertical'
          className='min-w-0 flex-1'
        >
          {fields.length > 0 ? (
            <Select
              value={filter.key}
              onValueChange={key =>
                onChange({ key, ...startOf(fields.find(item => item.key === key)?.type ?? 'unknown') })
              }
            >
              <SelectTrigger
                id={`${id}-field`}
                className='w-full'
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {known.map(item => (
                  <SelectItem
                    key={item.key}
                    value={item.key}
                  >
                    {item.key === 'item' ? t('wholeEntry') : item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <Input
              id={`${id}-field`}
              value={filter.key}
              onChange={event => onChange({ ...filter, key: event.target.value })}
            />
          )}
        </FormField>
        <Button
          type='button'
          variant='ghost'
          size='icon-md'
          aria-label={t('removeFilter')}
          onClick={() => onChange(null)}
        >
          <IconTrash className='size-4 text-danger' />
        </Button>
      </div>
      <FormField
        controlId={`${id}-operator`}
        label={t('condition')}
        layout='vertical'
      >
        <Select
          value={filter.operator}
          onValueChange={(operator: AutomationConditionOperator) =>
            onChange(
              unaryOperators.has(operator)
                ? { key: filter.key, operator }
                : { key: filter.key, operator, value: filter.value ?? '' }
            )
          }
        >
          <SelectTrigger
            id={`${id}-operator`}
            className='w-full'
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {shown.map(operator => (
              <SelectItem
                key={operator}
                value={operator}
              >
                {conditionOperatorLabel(label, operator)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>
      {unaryOperators.has(filter.operator) ? null : (
        <AutomationLiteralValueEditor
          id={`${id}-value`}
          value={filter.value}
          onChange={value => onChange({ ...filter, value })}
        />
      )}
    </div>
  )
}
