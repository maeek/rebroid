'use client'

import { useContext, useId, useState, type ReactNode } from 'react'
import { fieldReference, fieldText } from '@rebroid/core/automation/command-registry'
import { maxWorkflowInputs } from '@rebroid/core/automation/workflow-inputs'
import { IconCursorText, IconLink, IconLock, IconPlus, IconUnlink, IconVariable } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { asDynamicTranslator } from '@/i18n/dynamic-translator'
import { WorkflowInputDeclarationsContext, WorkflowVariableCreationContext } from './automation-input-bindings'
import { asTemplate, TemplateInput, TextPreview, textValue } from './text-with-values'
import { workflowInputKey } from './workflow-input-key'
import { inputId, outputId, useWorkflowValues, type AcceptedInputs, type WorkflowValue } from './workflow-values'
import { WorkflowVariableChip } from './workflow-variable-chip'
import type { AutomationStepReferenceOption } from './automation-value-ref-constants'

type BindableFieldProps = {
  label: string
  description?: ReactNode
  error?: string
  hint?: ReactNode
  required?: boolean
  value: unknown
  type: 'string' | 'number' | 'boolean'
  accepts: AcceptedInputs
  /** Whether the field can be a text with values in it. A choice between words cannot. */
  takesText: boolean
  multiline?: boolean
  stepOptions: readonly AutomationStepReferenceOption[]
  /** A switch stays on the line of its label. */
  layout?: 'vertical' | 'horizontal'
  /** Offers the inputs as chips right under the field. */
  chips?: boolean
  /** What the field gets when its value no longer comes from the workflow and none was there before. */
  fallback: unknown
  onChange: (next: unknown) => void
  /** The control for a value that is written in the step. */
  children: ReactNode
}

const textAt = (id: string, text: string, insert: string) => {
  const control = document.getElementById(id)
  const isText = control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement
  const start = (isText && control.selectionStart) || 0
  const end = (isText && control.selectionEnd) || start
  // A field that was never in focus reports its start, where nobody means to write.
  const [from, to] = start === 0 && end === 0 ? [text.length, text.length] : [start, end]
  return { text: text.slice(0, from) + insert + text.slice(to), cursor: from + insert.length }
}

const focusAt = (id: string, cursor?: number) =>
  requestAnimationFrame(() => {
    const control = document.getElementById(id)
    control?.focus()
    if (cursor !== undefined && (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement))
      control.setSelectionRange(cursor, cursor)
  })

/** A field whose value is written in the step or comes from the workflow when it runs. */
export function BindableField({
  label,
  description,
  error,
  hint,
  required,
  value,
  type,
  accepts,
  takesText,
  multiline = false,
  stepOptions,
  layout = 'vertical',
  chips = false,
  fallback,
  onChange,
  children
}: BindableFieldProps) {
  const t = useTranslations('automationSteps.binding')
  const tValue = useTranslations('managementSteps.value')
  const [open, setOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const [literal, setLiteral] = useState<{ value: unknown } | null>(null)
  const controlId = useId()
  const triggerId = useId()
  const searchId = useId()
  const declarations = useContext(WorkflowInputDeclarationsContext)
  const renderCreate = useContext(WorkflowVariableCreationContext)
  const values = useWorkflowValues({ type, accepts, takesText, stepOptions })

  const inputKey = workflowInputKey(value)
  const reference = fieldReference(value)
  const template = takesText ? fieldText(value) : undefined
  // A text stays one while it is edited, so that taking out its last value does not change the field under the cursor.
  const [editsTemplate, setEditsTemplate] = useState(typeof template === 'string')
  const bound = Boolean(inputKey ?? reference)
  const asText = !bound && (typeof template === 'string' || (editsTemplate && typeof value === 'string'))
  const templateText = typeof template === 'string' ? template : asTemplate(typeof value === 'string' ? value : '')

  const selectedId = () => {
    if (inputKey) return inputId(inputKey)
    return reference?.source === 'stepOutput' ? outputId(reference.stepId, reference.outputKey) : ''
  }
  const selected = values.find(({ id }) => id === selectedId())

  const bind = (binding: unknown) => {
    if (!bound) setLiteral({ value: asText ? textValue(templateText) : value })
    setEditsTemplate(false)
    onChange(binding)
    setOpen(false)
  }
  const insert = (placeholder: string) => {
    const next = textAt(controlId, templateText, placeholder)
    setEditsTemplate(true)
    onChange(textValue(next.text))
    setOpen(false)
    focusAt(controlId, next.cursor)
  }
  const isEmpty = !asText && (value === undefined || value === null || value === '')
  const choose = ({ binding, placeholder }: WorkflowValue) => {
    if (binding && (isEmpty || bound || placeholder === null)) bind(binding)
    else if (placeholder !== null) insert(placeholder)
  }
  const editAsText = selected?.placeholder
    ? () => {
        const text = selected.placeholder ?? ''
        setEditsTemplate(true)
        onChange({ $text: text })
        focusAt(controlId, text.length)
      }
    : undefined

  const takesInputs = accepts !== 'none'
  const allowSecret = accepts === 'secret' || accepts === 'text-and-secret'
  const canCreate = takesInputs && renderCreate && declarations.length < maxWorkflowInputs
  const canPick = takesInputs || values.length > 0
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
          className='-my-1.5 text-xs text-primary'
          aria-label={bound ? t('changeSourceFor', { field: label }) : tValue('insertFor', { field: label })}
        >
          <IconVariable aria-hidden />
          {bound ? t('changeSource') : tValue('insert')}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align='end'
        className='grid w-80 max-w-[calc(100vw-2rem)] gap-1 p-2'
        aria-label={t('valueFor', { field: label })}
        initialFocus={values.length > 0 ? () => document.getElementById(searchId) : undefined}
        finalFocus={() => (creating || asText ? false : document.getElementById(triggerId))}
      >
        {values.length > 0 ? (
          <SingleSelectCombobox
            inline
            id={searchId}
            aria-label={t('searchFor', { field: label })}
            placeholder={tValue('search')}
            options={values.map(({ id, label: name, description: about, group }) => ({
              value: id,
              label: name,
              description: about,
              group
            }))}
            value={selected?.id ?? ''}
            onValueChange={id => {
              const chosen = values.find(item => item.id === id)
              if (chosen) choose(chosen)
            }}
          />
        ) : (
          <p className='px-2 py-2 text-sm text-foreground-muted'>{canCreate ? t('noInputs') : tValue('none')}</p>
        )}
        {canCreate ? (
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
        ) : null}
      </PopoverContent>
    </Popover>
  )

  const source = () => {
    if (reference?.source === 'runContext') {
      const name = reference.key.replace('.', '_')
      return { name: asDynamicTranslator(tValue)(`runValue.${name}`), kind: tValue('run') }
    }
    const name = selected?.label ?? inputKey ?? reference?.outputKey ?? ''
    if (!selected) return { name, kind: t('unavailable') }
    if (!inputKey) return { name, kind: selected.group }
    return { name, kind: selected.secret ? t('secretInput') : t('textInput') }
  }
  const control = () => {
    if (bound) {
      const { name, kind } = source()
      const InputIcon = selected?.secret ? IconLock : IconVariable
      const Icon = inputKey ? InputIcon : IconLink
      return (
        <BoundValue
          label={label}
          isInput={Boolean(inputKey)}
          onEditAsText={editAsText}
          onRemove={() => onChange(literal ? literal.value : fallback)}
        >
          <Icon
            aria-hidden
            className='size-4 shrink-0 text-primary'
          />
          <span className='min-w-0 font-mono [overflow-wrap:anywhere]'>{name}</span>
          <span className='text-xs text-foreground-muted [overflow-wrap:anywhere]'>{kind}</span>
        </BoundValue>
      )
    }
    if (!asText) return children
    return (
      <TemplateInput
        text={templateText}
        multiline={multiline}
        onChange={text => {
          setEditsTemplate(true)
          onChange(textValue(text))
        }}
      />
    )
  }

  // Inputs are few and named by the author, so a hand-made form offers them right under the field.
  const quickInputs =
    chips && !bound && !asText ? values.filter(({ binding }) => binding && '$input' in binding).slice(0, 6) : []
  return (
    <>
      <FormField
        controlId={controlId}
        layout={bound ? 'vertical' : layout}
        label={label}
        description={description}
        hint={hint}
        required={required}
        labelAction={picker}
        error={bound ? undefined : error}
      >
        {control()}
      </FormField>
      {typeof template === 'string' && !bound ? (
        <div className='-mt-1'>
          <TextPreview
            text={template}
            stepOptions={stepOptions}
          />
        </div>
      ) : null}
      {quickInputs.length > 0 ? (
        <div
          role='group'
          aria-label={t('quickInputsFor', { field: label })}
          className='-mt-1 flex min-w-0 flex-wrap items-center gap-1.5'
        >
          <span className='text-xs text-foreground-muted'>{t('useInput')}</span>
          {quickInputs.map(item => (
            <WorkflowVariableChip
              key={item.id}
              name={item.label}
              secret={item.secret}
              aria-label={t('useInputFor', { input: item.label, field: label })}
              title={t('useInputTitle', { input: item.label })}
              onClick={() => bind(item.binding)}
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
  isInput,
  onEditAsText,
  onRemove,
  children,
  ...attributes
}: {
  label: string
  isInput: boolean
  /** Turns the value into a text that more can be written around. */
  onEditAsText?: () => void
  onRemove: () => void
  children: ReactNode
  id?: string
  'aria-describedby'?: string
}) {
  const t = useTranslations('automationSteps.binding')
  const tValue = useTranslations('managementSteps.value')
  return (
    <div className='flex w-full min-w-0 items-center gap-1 rounded-control border border-control-border/35 bg-control pl-3'>
      <output
        {...attributes}
        className='flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 py-1 text-sm'
      >
        {children}
      </output>
      {onEditAsText ? (
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          title={tValue('editAsText')}
          aria-label={tValue('editAsTextFor', { field: label })}
          onClick={onEditAsText}
        >
          <IconCursorText aria-hidden />
        </Button>
      ) : null}
      <Button
        type='button'
        variant='ghost'
        size='icon-md'
        title={t('useFixedValue')}
        aria-label={isInput ? t('useFixedValueFor', { field: label }) : t('removeReferenceFor', { field: label })}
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
