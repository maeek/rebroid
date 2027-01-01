'use client'

import { IconPlus, IconTrash } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { NumberInput } from '@/components/ui/number-input'
import { Section } from '@/components/ui/section'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { AutomationReferencePicker } from '../value-ref/automation-reference-picker'
import { defaultLiteralValue, literalKind, typeForValueRef } from '../value-ref/automation-value-ref-utils'
import { AutomationConditionBuilder } from './automation-condition-builder'
import { AutomationLiteralValueEditor } from './automation-literal-value-editor'
import { ForEachSettings } from './for-each-settings'
import { MachinesSettings } from './machines-settings'
import type {
  AutomationConditionStepForm,
  AutomationRefStepForm,
  AutomationRepeatStepForm,
  AutomationStepForm,
  AutomationSwitchCaseForm,
  AutomationSwitchStepForm
} from '../../editor/step-form'
import type { ValueSource } from '../shared/step-values'
import type { AutomationStepReferenceOption } from '../value-ref/automation-value-ref-constants'

const createCase = (value: unknown): AutomationSwitchCaseForm => ({
  clientKey: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`,
  value,
  steps: []
})

export function AutomationStepBlockSettingsEditor({
  step,
  stepOptions,
  jumpTargets,
  values,
  titleOf,
  onChange
}: {
  step: Exclude<AutomationStepForm, { kind: 'action' }>
  stepOptions: AutomationStepReferenceOption[]
  /** What earlier steps give, in the detail that lists and machines need. */
  values: ReadonlyMap<string, ValueSource> | undefined
  titleOf: (step: AutomationStepForm) => string
  /** Steps a ref may jump back to, by saved ID. */
  jumpTargets?: Array<{ id: string; title: string }>
  onChange: (step: AutomationStepForm) => void
}) {
  if (step.kind === 'ref') {
    return (
      <RefStepSettings
        step={step}
        targets={jumpTargets ?? []}
        onChange={onChange}
      />
    )
  }
  if (step.kind === 'condition') {
    return (
      <ConditionBlockSettings
        step={step}
        stepOptions={stepOptions}
        onChange={onChange}
      />
    )
  }
  if (step.kind === 'switch') {
    return (
      <SwitchBlockSettings
        step={step}
        stepOptions={stepOptions}
        onChange={onChange}
      />
    )
  }
  if (step.kind === 'machines') {
    return (
      <MachinesSettings
        step={step}
        values={values}
        titleOf={titleOf}
        onChange={onChange}
      />
    )
  }
  if (step.kind === 'always') return <AlwaysSettings />
  if (step.mode === 'forEach') {
    return (
      <ForEachSettings
        step={step}
        values={values}
        titleOf={titleOf}
        onChange={onChange}
      />
    )
  }
  return (
    <RepeatBlockSettings
      step={step}
      stepOptions={stepOptions}
      onChange={onChange}
    />
  )
}

const AlwaysSettings = () => {
  const t = useTranslations('automationSteps.blockSettings')
  return <p className='text-sm text-pretty text-foreground-muted'>{t('always')}</p>
}

function ConditionBlockSettings({
  step,
  stepOptions,
  onChange
}: {
  step: AutomationConditionStepForm
  stepOptions: AutomationStepReferenceOption[]
  onChange: (step: AutomationStepForm) => void
}) {
  const t = useTranslations('automationSteps.blockSettings')
  return (
    <AutomationConditionBuilder
      id={`${step.clientKey}-condition`}
      label={t('condition')}
      value={step.condition}
      stepOptions={stepOptions}
      onChange={condition => onChange({ ...step, condition })}
    />
  )
}

function SwitchBlockSettings({
  step,
  stepOptions,
  onChange
}: {
  step: AutomationSwitchStepForm
  stepOptions: AutomationStepReferenceOption[]
  onChange: (step: AutomationStepForm) => void
}) {
  const t = useTranslations('automationSteps.blockSettings')
  const valueType = typeForValueRef(step.value, stepOptions)
  const newCaseValue = valueType === 'number' || valueType === 'boolean' ? defaultLiteralValue(valueType) : ''
  const updateCase = (clientKey: string, patch: Partial<AutomationSwitchCaseForm>) => {
    onChange({
      ...step,
      cases: step.cases.map(item => (item.clientKey === clientKey ? { ...item, ...patch } : item))
    })
  }

  return (
    <div className='grid gap-5'>
      <AutomationReferencePicker
        id={`${step.clientKey}-switch-value`}
        label={t('valueToMatch')}
        value={step.value}
        stepOptions={stepOptions}
        onChange={value => onChange({ ...step, value })}
      />
      <Section
        surface='plain'
        title={t('cases')}
        description={t('casesDescription')}
        contentClassName='gap-3'
      >
        <Button
          type='button'
          size='sm'
          variant='secondary'
          className='justify-self-start'
          onClick={() => onChange({ ...step, cases: [...step.cases, createCase(newCaseValue)] })}
        >
          <IconPlus className='size-4' />
          {t('addCase')}
        </Button>
        {step.cases.map((item, index) => (
          <div
            key={item.clientKey}
            className='grid min-w-0 gap-4 rounded-control bg-control/25 p-3'
          >
            <div className='flex items-end gap-2'>
              <div className='grid flex-1 gap-2'>
                <AutomationLiteralValueEditor
                  id={`${item.clientKey}-value`}
                  label={t('caseValue', { position: index + 1 })}
                  value={item.value}
                  onChange={value => updateCase(item.clientKey, { value })}
                />
                {step.cases.slice(0, index).some(previous => Object.is(previous.value, item.value)) ? (
                  <p className='text-xs text-warning'>{t('duplicateCase')}</p>
                ) : null}
                {valueType !== 'unknown' && literalKind(item.value) !== valueType ? (
                  <p className='text-xs text-warning'>{t('caseTypeMismatch')}</p>
                ) : null}
              </div>
              <Button
                type='button'
                size='icon-md'
                variant='ghost'
                aria-label={t('deleteCase')}
                onClick={() =>
                  onChange({ ...step, cases: step.cases.filter(current => current.clientKey !== item.clientKey) })
                }
              >
                <IconTrash className='size-4 text-danger' />
              </Button>
            </div>
          </div>
        ))}
      </Section>
    </div>
  )
}

function RepeatBlockSettings({
  step,
  stepOptions,
  onChange
}: {
  step: AutomationRepeatStepForm
  stepOptions: AutomationStepReferenceOption[]
  onChange: (step: AutomationStepForm) => void
}) {
  const t = useTranslations('automationSteps.blockSettings')
  return (
    <div className='grid gap-5'>
      <FormField
        label={t('mode')}
        layout='vertical'
      >
        <Select
          value={step.mode}
          onValueChange={mode => onChange({ ...step, mode: mode })}
        >
          <SelectTrigger className='w-full'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value='count'>{t('modeCount')}</SelectItem>
            <SelectItem value='while'>{t('modeWhile')}</SelectItem>
          </SelectContent>
        </Select>
      </FormField>
      {step.mode === 'count' ? (
        <NumberField
          id={`${step.clientKey}-count`}
          label={t('count')}
          value={step.count}
          onChange={count => onChange({ ...step, count, maxIterations: Math.max(step.maxIterations, count) })}
        />
      ) : (
        <AutomationConditionBuilder
          id={`${step.clientKey}-while`}
          label={t('modeWhile')}
          value={step.while}
          stepOptions={stepOptions}
          onChange={whilePredicate => onChange({ ...step, while: whilePredicate })}
        />
      )}
      {step.mode === 'while' || step.maxIterations < step.count ? (
        <NumberField
          id={`${step.clientKey}-max`}
          label={t('maxIterations')}
          description={step.mode === 'while' ? t('maxIterationsWhile') : t('maxIterationsCount')}
          value={step.maxIterations}
          onChange={maxIterations => onChange({ ...step, maxIterations })}
        />
      ) : null}
    </div>
  )
}

function RefStepSettings({
  step,
  targets,
  onChange
}: {
  step: AutomationRefStepForm
  targets: Array<{ id: string; title: string }>
  onChange: (step: AutomationStepForm) => void
}) {
  const t = useTranslations('automationSteps.blockSettings')
  const valid = targets.some(target => target.id === step.target)
  return (
    <div
      data-step-field='target'
      className='grid gap-5'
    >
      <FormField
        label={t('target')}
        layout='vertical'
        error={valid ? undefined : t('chooseTargetDescription')}
      >
        <Select
          value={valid ? step.target : ''}
          onValueChange={target => onChange({ ...step, target })}
        >
          <SelectTrigger className='w-full'>
            <SelectValue placeholder={t('targetPlaceholder')} />
          </SelectTrigger>
          <SelectContent>
            {targets.map(target => (
              <SelectItem
                key={target.id}
                value={target.id}
              >
                {t('targetOption', { step: target.title, id: target.id })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>
      <NumberField
        id={`${step.clientKey}-max-jumps`}
        label={t('maxJumps')}
        description={t('maxJumpsDescription')}
        value={step.maxJumps}
        onChange={maxJumps => onChange({ ...step, maxJumps })}
      />
    </div>
  )
}

function NumberField({
  id,
  label,
  description,
  value,
  onChange
}: {
  id: string
  label: string
  description?: string
  value: number
  onChange: (value: number) => void
}) {
  const t = useTranslations('automationSteps.blockSettings')
  return (
    <FormField
      layout='vertical'
      controlId={id}
      label={label}
      description={description}
      error={value > 1000 || !Number.isInteger(value) ? t('wholeNumber', { min: 1, max: 1000 }) : undefined}
    >
      <NumberInput
        id={id}
        min={1}
        max={1000}
        value={value}
        onChange={event => onChange(Math.max(1, Number(event.target.value) || 1))}
      />
    </FormField>
  )
}
