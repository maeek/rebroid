'use client'

import { createContext, useContext, useId, useState, type ReactNode } from 'react'
import {
  acceptsWorkflowInput,
  actionInputBinding,
  actionInputBindingType
} from '@rebroid/core/automation/command-registry'
import { maxWorkflowInputs } from '@rebroid/core/automation/workflow-inputs'
import { IconLink, IconLock, IconPlus, IconUnlink, IconVariable } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { workflowInputKey } from './workflow-input-key'
import { WorkflowVariableChip } from './workflow-variable-chip'
import type { AutomationStepReferenceOption } from './automation-value-ref-constants'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type { WorkflowInputDeclaration } from '@rebroid/core/automation/definition'

export const WorkflowInputDeclarationsContext = createContext<WorkflowInputDeclaration[]>([])

export const WorkflowVariableCreationContext = createContext<
  | ((options: {
      allowSecret: boolean
      onCreated: (key: string) => void
      onClose: () => void
      returnFocus: () => HTMLElement | null
    }) => ReactNode)
  | null
>(null)

export const AutomationInputContext = createContext<{
  command?: AutomationCommand
  input: Record<string, unknown>
  stepOptions: AutomationStepReferenceOption[]
  patchInput: (patch: Record<string, unknown>) => void
} | null>(null)

export function useAutomationField(field?: string) {
  const context = useContext(AutomationInputContext)
  const command = context?.command
  const properties = command?.inputSchema.properties
  const rawProperty: unknown =
    field && properties && typeof properties === 'object' ? Reflect.get(properties, field) : undefined
  const property = rawProperty && typeof rawProperty === 'object' ? (rawProperty as Record<string, unknown>) : undefined
  const type = field && command ? actionInputBindingType(command.uses, field, property) : undefined
  return { context, property, type }
}

type ActionFieldProps = {
  field?: string
  label: string
  description?: string
  error?: string
  children: ReactNode
}

export function AutomationActionField({ field, children, ...details }: ActionFieldProps) {
  const t = useTranslations('automationSteps.binding')
  const { context, type } = useAutomationField(field)
  const [open, setOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const [literal, setLiteral] = useState<{ value: unknown } | null>(null)
  const triggerId = useId()
  const searchId = useId()
  const declarations = useContext(WorkflowInputDeclarationsContext)
  const renderCreate = useContext(WorkflowVariableCreationContext)
  const command = context?.command
  if (!field || !type || !context || !command) {
    return (
      <FormField
        layout='vertical'
        {...details}
      >
        {children}
      </FormField>
    )
  }
  const { stepOptions } = context
  const value = context.input[field]
  const onChange = (next: unknown) => context.patchInput({ [field]: next })
  const current = actionInputBinding(value)
  const workflowKey = workflowInputKey(value)
  const bound = Boolean(current || workflowKey)
  const allowVariables = type === 'string' && acceptsWorkflowInput(command.uses, field, 'text')
  const allowSecret = allowVariables && acceptsWorkflowInput(command.uses, field, 'secret')
  const variableOptions =
    allowVariables && (open || workflowKey)
      ? declarations
          .filter(item => item.type === 'text' || allowSecret)
          .map(item => ({
            value: JSON.stringify([item.key]),
            label: item.key,
            description: item.type === 'secret' ? t('secret') : t('text'),
            group: t('workflowInputs'),
            inputType: item.type,
            binding: { $input: item.key }
          }))
      : []
  const outputOptions =
    open || current
      ? stepOptions.flatMap(step =>
          step.outputs
            .filter(output => output.type === type)
            .map(output => ({
              value: JSON.stringify([step.id, output.key]),
              label: output.label,
              description: output.description,
              group: step.label === step.id ? step.id : `${step.label} · ${step.id}`,
              inputType: undefined,
              binding: { $ref: { source: 'stepOutput', stepId: step.id, outputKey: output.key } }
            }))
        )
      : []
  const options = [...variableOptions, ...outputOptions]
  let selected = ''
  if (workflowKey) selected = JSON.stringify([workflowKey])
  else if (current) selected = JSON.stringify([current.stepId, current.outputKey])
  const selectedOption = options.find(option => option.value === selected)
  const bind = (binding: unknown) => {
    if (!bound) setLiteral({ value })
    onChange(binding)
    setOpen(false)
  }
  let actionKey: 'useInputOrOutput' | 'useOutput' | 'changeSource' = allowVariables ? 'useInputOrOutput' : 'useOutput'
  if (bound) actionKey = 'changeSource'
  // Inputs are few and named by the author, so offer them right under the field instead of behind the picker.
  const quickInputs = allowVariables ? declarations.filter(item => item.type === 'text' || allowSecret).slice(0, 6) : []
  const canPick = allowVariables || stepOptions.some(step => step.outputs.some(output => output.type === type))
  const picker = canPick && (
    <Popover
      open={open}
      onOpenChange={setOpen}
    >
      <PopoverTrigger asChild>
        <Button
          type='button'
          variant='ghost'
          size='sm'
          id={triggerId}
          className='-my-1 text-xs text-primary'
          aria-label={t(`${actionKey}For`, { field: details.label })}
        >
          {allowVariables ? <IconVariable aria-hidden /> : <IconLink aria-hidden />}
          {t(actionKey)}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align='end'
        className='grid w-80 max-w-[calc(100vw-2rem)] gap-1 p-2'
        aria-label={t('valueFor', { field: details.label })}
        initialFocus={options.length ? () => document.getElementById(searchId) : undefined}
        finalFocus={() => (creating ? false : document.getElementById(triggerId))}
      >
        {options.length ? (
          <SingleSelectCombobox
            inline
            id={searchId}
            aria-label={t('searchFor', { field: details.label })}
            placeholder={allowVariables ? t('searchInputsAndOutputs') : t('searchOutputs')}
            options={options}
            value={selected}
            onValueChange={selection => {
              const option = options.find(item => item.value === selection)
              if (option) bind(option.binding)
            }}
          />
        ) : (
          <p className='px-2 py-2 text-sm text-foreground-muted'>
            {declarations.length ? t('acceptsTextInputs') : t('noInputs')}
          </p>
        )}
        {allowVariables && renderCreate && declarations.length < maxWorkflowInputs && (
          <Button
            type='button'
            variant='ghost'
            size='sm'
            className='justify-start text-primary'
            onClick={() => {
              setOpen(false)
              setCreating(true)
            }}
          >
            <IconPlus aria-hidden /> {t('addInput')}
          </Button>
        )}
      </PopoverContent>
    </Popover>
  )
  const sourceLabel = workflowKey ?? selectedOption?.label ?? current?.outputKey
  let sourceType = selectedOption?.group
  if (workflowKey && selectedOption) {
    sourceType = selectedOption.inputType === 'secret' ? t('secretInput') : t('textInput')
  }
  if (!selectedOption) sourceType = t('unavailable')
  const SourceIcon = workflowKey ? IconVariable : IconLink
  const ValueIcon = workflowKey && selectedOption?.inputType === 'secret' ? IconLock : SourceIcon
  return (
    <>
      <FormField
        layout='vertical'
        {...details}
        labelAction={picker}
        error={bound ? undefined : details.error}
      >
        {bound ? (
          <BoundValue
            label={details.label}
            workflowKey={workflowKey}
            onRemove={() => onChange(literal ? literal.value : command.editor.inputDefaults[field])}
          >
            <ValueIcon
              aria-hidden
              className='size-4 shrink-0 text-primary'
            />
            <span className='min-w-0 font-mono [overflow-wrap:anywhere]'>{sourceLabel}</span>
            <span className='text-xs text-foreground-muted [overflow-wrap:anywhere]'>{sourceType}</span>
          </BoundValue>
        ) : (
          children
        )}
      </FormField>
      {!bound && quickInputs.length > 0 ? (
        <div
          role='group'
          aria-label={t('quickInputsFor', { field: details.label })}
          className='-mt-1 flex min-w-0 flex-wrap items-center gap-1.5'
        >
          <span className='text-xs text-foreground-muted'>{t('useInput')}</span>
          {quickInputs.map(item => (
            <WorkflowVariableChip
              key={item.key}
              name={item.key}
              secret={item.type === 'secret'}
              aria-label={t('useInputFor', { input: item.key, field: details.label })}
              title={t('useInputTitle', { input: item.key })}
              onClick={() => bind({ $input: item.key })}
            />
          ))}
        </div>
      ) : null}
      {creating &&
        renderCreate?.({
          allowSecret,
          onCreated: key => bind({ $input: key }),
          onClose: () => setCreating(false),
          returnFocus: () => document.getElementById(triggerId)
        })}
    </>
  )
}

function BoundValue({
  label,
  workflowKey,
  onRemove,
  children,
  ...attributes
}: {
  label: string
  workflowKey?: string
  onRemove: () => void
  children: ReactNode
  id?: string
  'aria-describedby'?: string
}) {
  const t = useTranslations('automationSteps.binding')
  return (
    <div className='flex w-full min-w-0 items-center gap-1 rounded-control border border-control-border/35 bg-control pl-3'>
      <output
        {...attributes}
        className='flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 py-1 text-sm'
      >
        {children}
      </output>
      <Button
        type='button'
        variant='ghost'
        size='icon-md'
        title={t('useFixedValue')}
        aria-label={workflowKey ? t('useFixedValueFor', { field: label }) : t('removeReferenceFor', { field: label })}
        onClick={() => {
          onRemove()
          const { id } = attributes
          if (id) queueMicrotask(() => document.getElementById(id)?.focus())
        }}
      >
        <IconUnlink aria-hidden />
      </Button>
    </div>
  )
}
