'use client'

import { useState, type ReactNode } from 'react'
import { fieldReference, fieldText } from '@rebroid/core/automation/command-registry'
import { isSameRef } from '@rebroid/core/automation/management/ref'
import { maxWorkflowInputValueLength } from '@rebroid/core/automation/workflow-inputs'
import { IconTrash } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { needsValue, workflowIdOf } from '@/shared/model/workflows/runnable-workflow'
import { kindsOfType, type MachineKind } from '@/shared/model/workflows/workflow-machine'
import { ResourcePicker } from '@/shared/ui/resource-picker/resource-picker'
import { refName, useRunnableWorkflows, useWorkflowResources } from '@/shared/ui/resource-picker/use-workflow-resources'
import { useAskAtRun } from '../../steps/shared/ask-at-run-context'
import { BindableField } from '../../steps/value-ref/bindable-field'
import { workflowInputKey } from '../../steps/value-ref/workflow-input-key'
import { useFormState } from './form-context'
import { MachineControl } from './machine-fields'
import { isRecord, without, type Path, type Schema, type Values } from './management-schema'
import { ChoiceControl, TextControl } from './plain-fields'
import { SecretInputField } from './secret-input-field'
import { useWorkflowObjects } from './workflow-objects'
import { WrittenField } from './written-fields'
import type { BindingValue, RunnableInput } from '@/shared/contracts/workflow-resources'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import type { ManagedRef } from '@rebroid/core/automation/management/action'

/** What the step runs. Undefined while it takes the workflow from a value, or while nobody knows what that needs. */
const useChosen = () => {
  const { values } = useFormState()
  return useRunnableWorkflows(true)?.get(workflowIdOf(values) ?? '')
}

/** Changes the workflow of the step, and takes out the values that the new one does not have. */
export const useChooseWorkflow = () => {
  const { values, replace } = useFormState()
  const workflows = useRunnableWorkflows(true)
  return (workflow: unknown) => {
    const next = { ...values, workflow }
    const runs = workflows?.get(workflowIdOf(next) ?? '')?.runs
    if (!runs) return replace(next)
    const known = new Set(runs.inputs.map(({ key }) => key))
    const inputs = isRecord(values.inputs) ? values.inputs : {}
    const kept = Object.fromEntries(Object.entries(inputs).filter(([key]) => known.has(key)))
    const before = workflows?.get(workflowIdOf(values) ?? '')?.runs
    const keepsMachine = runs.machineType !== null && (!before || before.machineType === runs.machineType)
    replace({
      ...without(next, 'inputs', ...(keepsMachine ? [] : ['machine'])),
      ...(Object.keys(kept).length > 0 && { inputs: kept })
    })
  }
}

type FieldProps = { path: Path; value: unknown; onChange: (next: unknown) => void; required: boolean }

/** The machine for the other workflow, of the type that it runs on. Nothing for one that runs without a machine. */
export function RunMachineField(props: FieldProps) {
  const chosen = useChosen()
  if (!chosen)
    return (
      <MachineControl
        {...props}
        purpose='run'
      />
    )
  const { machineType } = chosen.runs
  if (machineType !== null)
    return (
      <TypedMachineField
        {...props}
        type={machineType}
      />
    )
  if (props.value === undefined) return null
  return (
    <UnusedMachine
      {...props}
      workflow={chosen.name}
    />
  )
}

function UnusedMachine({ path, value, onChange, workflow }: FieldProps & { workflow: string }) {
  const t = useTranslations('managementSteps.form')
  const { command, text } = useFormState()
  return (
    <UnusedValues label={t('unusedMachine', { workflow })}>
      <UnusedValue
        name={text.field(command.uses, path) ?? t('machine')}
        value={value}
        onRemove={() => onChange(undefined)}
      />
    </UnusedValues>
  )
}

function TypedMachineField({ value, onChange, type }: FieldProps & { type: WorkflowMachineType }) {
  const t = useTranslations('managementSteps')
  const { command, stepOptions } = useFormState()
  const kinds = kindsOfType(type)
  const [chosenKind, setChosenKind] = useState<MachineKind>()
  // A device names itself alike in Rebroid and outside, so only the list tells the two apart.
  const phones = useWorkflowResources({ kind: 'connected-phone' }, type === 'android').found?.items ?? []
  const stored = isRecord(value) ? (value as ManagedRef | BindingValue) : undefined
  const isPhone = phones.some(({ ref }) => stored && isSameRef('connected-phone', ref, stored as ManagedRef))
  const wanted = chosenKind ?? (isPhone ? 'connected-phone' : undefined)
  const kind = kinds.find(item => item === wanted) ?? kinds[0]
  const { single } = useWorkflowObjects(kind, stepOptions, false)
  const { ask } = useAskAtRun(kind)
  const label = t(`kind.${kind}.name`)
  return (
    <div className='grid min-w-0 gap-4'>
      {kinds.length > 1 && (phones.length > 0 || kind === 'connected-phone') ? (
        <FormField
          layout='vertical'
          label={t('form.kindOfMachine')}
        >
          <ChoiceControl
            choices={kinds.map(item => ({ value: item, label: t(`kind.${item}.name`) }))}
            value={kind}
            onChange={next => {
              setChosenKind(kinds.find(item => item === next))
              onChange(undefined)
            }}
          />
        </FormField>
      ) : null}
      <FormField
        layout='vertical'
        label={label}
        required
      >
        <ResourcePicker
          key={kind}
          kind={kind}
          uses={command.uses}
          value={stored}
          fromWorkflow={single}
          askAtRun={() => ask(label, key => onChange({ $input: key }))}
          onChange={onChange}
        />
      </FormField>
    </div>
  )
}

/** The values for the inputs of the other workflow: its own fields, or names and values while it is not known. */
export function RunInputsField({ schema, ...props }: FieldProps & { schema: Schema }) {
  const t = useTranslations('managementSteps.form')
  const { command, text } = useFormState()
  const { path, value, onChange } = props
  const chosen = useChosen()
  if (!chosen)
    return (
      <WrittenField
        {...props}
        schema={schema}
      />
    )
  const values: Values = isRecord(value) ? value : {}
  const change = (key: string, next: unknown) => {
    const inputs = next === undefined ? without(values, key) : { ...values, [key]: next }
    onChange(Object.keys(inputs).length > 0 ? inputs : undefined)
  }
  const { inputs } = chosen.runs
  const unused = Object.keys(values).filter(key => !inputs.some(input => input.key === key))
  if (inputs.length === 0 && unused.length === 0) return null
  const label = text.field(command.uses, path) ?? ''
  return (
    <div
      role='group'
      aria-label={label}
      data-wide
      className='grid min-w-0 gap-5 border-t border-surface-border/60 pt-4'
    >
      <p className='text-sm font-medium'>{label}</p>
      {inputs.map(input => (
        <div
          key={input.key}
          data-management-field={[...path, input.key].join('.')}
          className='min-w-0'
        >
          <RunInput
            input={input}
            value={values[input.key]}
            onChange={next => change(input.key, next)}
          />
        </div>
      ))}
      {unused.length > 0 ? (
        <UnusedValues label={t('unusedInputs', { workflow: chosen.name })}>
          {unused.map(key => (
            <UnusedValue
              key={key}
              field={[...path, key].join('.')}
              name={key}
              value={values[key]}
              onRemove={() => change(key, undefined)}
            />
          ))}
        </UnusedValues>
      ) : null}
    </div>
  )
}

type RunInputProps<Input> = { input: Input; value: unknown; onChange: (next: unknown) => void }

function RunInput({ input, ...props }: RunInputProps<RunnableInput>) {
  const t = useTranslations('managementSteps.form')
  if (input.type === 'resource')
    return (
      <RunObjectInput
        {...props}
        input={input}
      />
    )
  if (input.type === 'secret')
    return (
      <SecretInputField
        {...props}
        label={input.key}
        hint={input.saved ? t('savedSecret') : undefined}
        required={needsValue(input)}
      />
    )
  return (
    <RunTextInput
      {...props}
      input={input}
    />
  )
}

function RunTextInput({ input, value, onChange }: RunInputProps<Extract<RunnableInput, { type: 'text' }>>) {
  const { stepOptions } = useFormState()
  return (
    <BindableField
      label={input.key}
      required={needsValue(input)}
      value={value}
      type='string'
      accepts='text'
      takesText
      stepOptions={stepOptions}
      fallback={undefined}
      onChange={onChange}
    >
      <TextControl
        multiline={false}
        maxLength={maxWorkflowInputValueLength}
        placeholder={input.default}
        value={typeof value === 'string' ? value : ''}
        onChange={next => onChange(next === '' ? undefined : next)}
      />
    </BindableField>
  )
}

/** An object goes to the other workflow as text, as the one that a person picks at a start does. */
const objectIn = (value: unknown): ManagedRef | BindingValue | undefined => {
  if (isRecord(value)) return value as BindingValue
  if (typeof value !== 'string') return undefined
  try {
    const ref: unknown = JSON.parse(value)
    return isRecord(ref) ? (ref as unknown as ManagedRef) : undefined
  } catch {
    return undefined
  }
}

function RunObjectInput({ input, value, onChange }: RunInputProps<Extract<RunnableInput, { type: 'resource' }>>) {
  const t = useTranslations('managementSteps.form')
  const { stepOptions } = useFormState()
  const { key, kind } = input
  const { single } = useWorkflowObjects(kind, stepOptions, false)
  const { ask } = useAskAtRun(kind)
  return (
    <FormField
      layout='vertical'
      label={key}
      required={needsValue(input)}
    >
      <ResourcePicker
        kind={kind}
        value={objectIn(value)}
        fromWorkflow={single}
        none={input.required ? undefined : { label: t('notSet'), onClear: () => onChange(undefined) }}
        askAtRun={() => ask(key, name => onChange({ $input: name }))}
        onChange={next => onChange('$input' in next || '$ref' in next ? next : JSON.stringify(next))}
      />
    </FormField>
  )
}

/** Values that the other workflow no longer takes, which would stop the run. */
const UnusedValues = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className='grid min-w-0 gap-2'>
    <p className='text-sm text-foreground-muted'>{label}</p>
    <ul
      aria-label={label}
      className='grid min-w-0 gap-1'
    >
      {children}
    </ul>
  </div>
)

const shownValue = (value: unknown): string => {
  const input = workflowInputKey(value)
  if (input) return input
  const ref = fieldReference(value)
  if (ref) return ref.source === 'stepOutput' ? `${ref.stepId} → ${ref.outputKey}` : ref.key
  if (isRecord(value)) return fieldText(value) ?? refName(value as unknown as ManagedRef)
  return typeof value === 'string' ? value : ''
}

const UnusedValue = ({
  name,
  value,
  field,
  onRemove
}: {
  name: string
  value: unknown
  field?: string
  onRemove: () => void
}) => {
  const t = useTranslations('managementSteps.resource')
  return (
    <li
      data-management-field={field}
      className='flex min-w-0 items-center gap-2 text-sm'
    >
      <span className='min-w-0 flex-1 truncate'>
        {name} <span className='text-foreground-muted'>{shownValue(value)}</span>
      </span>
      <Button
        type='button'
        variant='ghost'
        size='icon-sm'
        title={t('remove', { name })}
        aria-label={t('remove', { name })}
        onClick={onRemove}
      >
        <IconTrash aria-hidden />
      </Button>
    </li>
  )
}
