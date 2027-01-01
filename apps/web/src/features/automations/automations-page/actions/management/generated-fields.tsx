'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { workflowRunUses } from '@rebroid/core/automation/workflow-run-step'
import { IconPencil } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
import { Switch } from '@/components/ui/switch'
import { ResourceListPicker } from '@/shared/ui/resource-picker/resource-list-picker'
import { ResourcePicker } from '@/shared/ui/resource-picker/resource-picker'
import { useAskAtRun } from '../../steps/shared/ask-at-run-context'
import { BindableField } from '../../steps/value-ref/bindable-field'
import { NoInputState } from '../shared/action-fields'
import { AdvancedActionFields } from '../shared/advanced-action-fields'
import { amountOf, specialValues } from './amounts'
import { DeletedDisksField, DiscField, DiskField } from './disk-fields'
import { FormStateContext, useFieldValue, useFormState } from './form-context'
import { hasWideForm, isShownField } from './form-layouts'
import { MachineControl } from './machine-fields'
import {
  choicesOf,
  fieldsOf,
  formOf,
  isRecord,
  leavesOf,
  leavesAlone,
  valueAt,
  withValue,
  type FieldNode
} from './management-schema'
import { useManagementText } from './management-text'
import { ChoiceControl, NumberControl, SpecialValue, TextControl, useNumberIssue } from './plain-fields'
import { RunInputsField, RunMachineField, useChooseWorkflow } from './run-workflow-fields'
import { SecretInputField } from './secret-input-field'
import { useStepValues } from './step-summary'
import { hostOfStep, machineOfStep, useWorkflowObjects } from './workflow-objects'
import { WrittenField } from './written-fields'
import type { BindingValue } from '@/shared/contracts/workflow-resources'
import type { WorkflowCommand } from '@/shared/contracts/workflow-steps'
import type { ManagedRef, ManagementField } from '@rebroid/core/automation/management/action'

type FieldProps = { node: FieldNode }
type FieldOf<Type extends ManagementField['type']> = Extract<ManagementField, { type: Type }>

const longTextFrom = 400
/** Left out, these are not off: Rebroid or the template decides. A switch would show something that is not so. */
const decidedElsewhere = new Set([
  'enabled',
  'keepHome',
  'clipboard',
  'uploads',
  'downloads',
  'internet',
  'networkPolicyEnabled',
  'networkPolicyAllowInternet'
])
const nameOf = ({ path }: FieldNode) => path.join('.')
/** A step that is stored already can hold the word. */
const meansOn = (value: unknown) => value === true || value === 'true'

/** The name and the explanation of a field. */
const useWords = ({ path, field }: FieldNode) => {
  const { command, text } = useFormState()
  return {
    label: text.field(command.uses, path, field) ?? path.at(-1) ?? '',
    description: text.help(command.uses, path)
  }
}

/** What a field reads as while it is left out. */
const useUnset = () => {
  const t = useTranslations('managementSteps.form')
  const { command } = useFormState()
  if (command.management?.reads) return t('notSet')
  return leavesAlone(command.uses) ? t('unchanged') : t('byDefault')
}

function ObjectField({
  node,
  field,
  onPick
}: FieldProps & { field: FieldOf<'resource'>; onPick?: (next: unknown) => void }) {
  const tNone = useTranslations('managementSteps.resource')
  const { command, values, stepOptions, text } = useFormState()
  const [value, setStored] = useFieldValue(node.path)
  const setValue = onPick ?? setStored
  const { label, description } = useWords(node)
  const { kind } = field
  const losesData = command.losesData === true
  const { single, lists } = useWorkflowObjects(kind, stepOptions, losesData)
  const { ask } = useAskAtRun(kind)
  const query = {
    kind,
    uses: command.uses,
    hostId: hostOfStep(fieldsOf(command) ?? {}, values, node.path[0]),
    machine: kind === 'guest-tools' ? machineOfStep(values) : undefined
  }
  const unset = useUnset()
  const none = () => {
    if (node.required) return undefined
    if (field.nullable) return { label: text.none(command.uses, node.path), onClear: () => setValue(null) }
    return { label: unset, onClear: () => setValue(undefined) }
  }
  return (
    <FormField
      layout='vertical'
      label={label}
      description={description}
      required={node.required}
    >
      {field.many ? (
        <ResourceListPicker
          {...query}
          value={value as readonly ManagedRef[] | BindingValue | undefined}
          fromWorkflow={single}
          wholeLists={lists}
          onChange={setValue}
        />
      ) : (
        <ResourcePicker
          {...query}
          value={isRecord(value) ? (value as ManagedRef | BindingValue) : undefined}
          fromWorkflow={single}
          none={none()}
          askAtRun={() => ask(label, key => setValue({ $input: key }))}
          askAtRunRefused={losesData ? tNone('askRefused') : undefined}
          onChange={setValue}
        />
      )}
    </FormField>
  )
}

function SecretField({ node }: FieldProps) {
  const [value, setValue] = useFieldValue(node.path)
  const { label, description } = useWords(node)
  return (
    <SecretInputField
      label={label}
      description={description}
      required={node.required}
      value={value}
      onChange={setValue}
    />
  )
}

/** The workflow that a step runs. Another one has other inputs and can run on another type of machine. */
function RunWorkflowField(props: FieldProps & { field: FieldOf<'resource'> }) {
  const choose = useChooseWorkflow()
  return (
    <ObjectField
      {...props}
      onPick={choose}
    />
  )
}

/** A text, a number or a switch, which can also come from the workflow. */
function ScalarField({ node, type }: FieldProps & { type: 'string' | 'number' | 'boolean' }) {
  const t = useTranslations('managementSteps.form')
  const { command, stepOptions, text } = useFormState()
  const [value, setValue] = useFieldValue(node.path)
  const { label, description } = useWords(node)
  const unset = useUnset()
  const numberIssue = useNumberIssue()
  const { path, schema, required, field } = node
  const { uses } = command
  const choices = choicesOf(schema)
  const amount = amountOf(path)
  const isFilter = type === 'boolean' && command.management?.reads === true
  const specials = type === 'boolean' ? [] : specialValues(uses, path, field.nullable === true, text)
  const special = value === undefined ? undefined : specials.find(item => item.value === value)
  const isLong = typeof schema.maxLength === 'number' && schema.maxLength >= longTextFrom
  const isSwitch =
    type === 'boolean' && !required && unset === t('byDefault') && !decidedElsewhere.has(path.at(-1) ?? '')

  const empty = required ? undefined : unset

  const control = () => {
    if (type === 'boolean') {
      // Off is what such an option is without a word about it.
      if (isSwitch)
        return (
          <Switch
            checked={meansOn(value ?? schema.default)}
            onCheckedChange={checked => setValue(checked || schema.default === true ? checked : undefined)}
          />
        )
      return (
        <ChoiceControl
          choices={['true', 'false'].map(choice => ({
            value: choice,
            label: text.option(uses, path, choice) ?? (choice === 'true' ? t('on') : t('off'))
          }))}
          value={value === undefined ? undefined : String(meansOn(value))}
          unset={isFilter && !required ? t('any') : empty}
          placeholder={t('notSet')}
          onChange={next => setValue(next === undefined ? undefined : next === 'true')}
        />
      )
    }
    if (choices) {
      const nothing = field.nullable ? [{ value: 'null', label: text.none(uses, path) }] : []
      const chosen = value === null ? 'null' : value
      return (
        <ChoiceControl
          choices={[
            ...nothing,
            ...choices.map(choice => ({
              value: String(choice),
              label: text.option(uses, path, String(choice)) ?? String(choice)
            }))
          ]}
          value={typeof chosen === 'string' || typeof chosen === 'number' ? String(chosen) : undefined}
          unset={required ? undefined : unset}
          placeholder={t('notSet')}
          onChange={next => setValue(next === 'null' ? null : choices.find(choice => String(choice) === next))}
        />
      )
    }
    if (type === 'number')
      return (
        <NumberControl
          value={special ? undefined : value}
          schema={schema}
          amount={amount}
          placeholder={special?.label ?? (typeof schema.default === 'number' ? String(schema.default) : empty)}
          onChange={setValue}
        />
      )
    return (
      <TextControl
        multiline={isLong}
        placeholder={special?.label ?? empty}
        maxLength={typeof schema.maxLength === 'number' ? schema.maxLength : undefined}
        value={typeof value === 'string' ? value : ''}
        onChange={next => setValue(next === '' ? undefined : next)}
      />
    )
  }
  return (
    <div
      className='grid min-w-0 gap-2'
      data-wide={isLong || undefined}
    >
      <BindableField
        label={label}
        description={description}
        error={special ? undefined : numberIssue(value, schema, amount)}
        required={required}
        layout={isSwitch ? 'horizontal' : 'vertical'}
        value={value}
        type={type}
        accepts={type === 'string' ? 'text' : 'none'}
        takesText={type === 'string' && !choices}
        multiline={isLong}
        stepOptions={stepOptions}
        fallback={undefined}
        onChange={setValue}
      >
        {control()}
      </BindableField>
      {choices
        ? null
        : specials.map(item => (
            <SpecialValue
              key={String(item.value)}
              label={item.label}
              checked={value === item.value}
              onChange={checked => setValue(checked ? item.value : undefined)}
            />
          ))}
    </div>
  )
}

/** A field that is written in the step as a whole, such as a list. */
function WholeField({ node }: FieldProps) {
  const { command } = useFormState()
  const [value, onChange] = useFieldValue(node.path)
  const { uses } = command
  const { path, required, schema } = node
  const leaf = path.at(-1)
  const props = { path, value, onChange, required }
  if (leaf === 'disk') return <DiskField {...props} />
  if (leaf === 'cdrom') return <DiscField {...props} />
  if (uses === 'rebroid.vm.delete' && leaf === 'disks') return <DeletedDisksField {...props} />
  if (uses === workflowRunUses)
    return leaf === 'machine' ? (
      <RunMachineField {...props} />
    ) : (
      <RunInputsField
        {...props}
        schema={schema}
      />
    )
  if (leaf === 'target')
    return (
      <MachineControl
        {...props}
        purpose={uses.startsWith('rebroid.shortcut.') ? 'shortcut' : 'target'}
      />
    )
  return (
    <WrittenField
      {...props}
      schema={schema}
    />
  )
}

/** Several fields that belong together. One that can be left out as a whole has a switch. */
function GroupField({ node, nested = false }: FieldProps & { nested?: boolean }) {
  const { command, text } = useFormState()
  const [value, setValue] = useFieldValue(node.path)
  const { label, description } = useWords(node)
  const { field, required, children = [] } = node
  const isOptional = field.nullable === true
  const isOn = isRecord(value)
  const heading = isOptional ? (
    <FormField
      layout='horizontal'
      label={label}
      description={isOn ? description : [text.none(command.uses, node.path), description].filter(Boolean).join('. ')}
    >
      <Switch
        checked={isOn}
        onCheckedChange={on => {
          if (on) setValue({})
          else setValue(required || leavesAlone(command.uses) ? null : undefined)
        }}
      />
    </FormField>
  ) : (
    <div className='grid gap-0.5'>
      <p className='text-sm font-medium'>{label}</p>
      {description ? <p className='text-xs text-foreground-muted'>{description}</p> : null}
    </div>
  )
  return (
    <div
      role='group'
      aria-label={label}
      data-wide
      className={nested ? 'grid min-w-0 gap-4' : 'grid min-w-0 gap-4 border-t border-surface-border/60 pt-4'}
    >
      {heading}
      {isOn || !isOptional ? <FieldList nodes={children} /> : null}
    </div>
  )
}

function AnyField({ node }: FieldProps) {
  const { command } = useFormState()
  const { field } = node
  if (node.children) return <GroupField node={node} />
  if (field.type === 'resource') {
    const Field = command.uses === workflowRunUses ? RunWorkflowField : ObjectField
    return (
      <Field
        node={node}
        field={field}
      />
    )
  }
  if (field.secret) return <SecretField node={node} />
  if (field.type === 'string' || field.type === 'number' || field.type === 'boolean')
    return (
      <ScalarField
        node={node}
        type={field.type}
      />
    )
  return <WholeField node={node} />
}

/** One column beside the canvas, and two where the form has the room. */
function FieldList({ nodes }: { nodes: readonly FieldNode[] }) {
  return (
    <div className='@container'>
      <div className='grid min-w-0 gap-x-6 gap-y-5 @2xl:grid-cols-2'>
        {nodes.map(node => (
          <div
            key={nameOf(node)}
            data-management-field={nameOf(node)}
            className='min-w-0 empty:hidden has-[>[data-wide]]:col-span-full'
          >
            <AnyField node={node} />
          </div>
        ))}
      </div>
    </div>
  )
}

/** Keeps the fields that pass, and the objects around them. An object that can be left out stays in one piece. */
const pick = (nodes: readonly FieldNode[], keep: (node: FieldNode) => boolean): FieldNode[] =>
  nodes.flatMap(node => {
    if (!node.children || node.field.nullable) return keep(node) ? [node] : []
    const children = pick(node.children, keep)
    return children.length > 0 ? [{ ...node, children }] : []
  })

const focusable = 'input, textarea, button, select, [tabindex="0"]'

/** Shows a field that a problem is about, and puts the cursor in it. */
const focusOn = (form: HTMLElement | null, field: string) => {
  const named = [...(form?.querySelectorAll<HTMLElement>('[data-management-field]') ?? [])].filter(element => {
    const name = element.dataset.managementField ?? ''
    return field === name || field.startsWith(`${name}.`)
  })
  // The field itself comes after the objects around it.
  const target = named.at(-1)
  target?.scrollIntoView({ block: 'center' })
  const control = target?.querySelector<HTMLElement>('[id][aria-describedby], input, textarea') ?? undefined
  const fallback = target?.querySelector<HTMLElement>(focusable)
  ;(control ?? fallback)?.focus({ preventScroll: true })
}

type FormProps = {
  command: WorkflowCommand
  input: Record<string, unknown>
  onChange: (next: Record<string, unknown>) => void
  /** Opens and focuses this field, such as `recipe.memoryMb`. */
  focusField?: string
  /** Changes when somebody asks for the same field again. */
  focusRequest?: unknown
}

function Form({ command, input, onChange, focusField, focusRequest }: FormProps) {
  const t = useTranslations('managementSteps.form')
  const text = useManagementText()
  const form = useRef<HTMLDivElement>(null)
  const nodes = useMemo(() => formOf(command), [command])
  // Decided once, so that a field does not move while somebody fills it in.
  const [shown] = useState(() => {
    const isShown = (node: FieldNode): boolean =>
      node.required || isShownField(command.uses, node.path[0]) || valueAt(input, node.path) !== undefined
    return new Set(leavesAndOptionalGroups(nodes).filter(isShown).map(nameOf))
  })
  const isAlone = shown.size === 0
  const first = isAlone ? nodes : pick(nodes, node => shown.has(nameOf(node)))
  const more = isAlone ? [] : pick(nodes, node => !shown.has(nameOf(node)))
  const isInMore = focusField !== undefined && leavesOf(more).some(node => focusField.startsWith(nameOf(node)))
  useEffect(() => {
    if (!focusField) return
    const frame = requestAnimationFrame(() => focusOn(form.current, focusField))
    return () => cancelAnimationFrame(frame)
  }, [focusField, focusRequest])
  if (nodes.length === 0) return <NoInputState message={t('noFields')} />
  return (
    <FormStateContext
      value={{
        command,
        root: command.inputSchema,
        values: input,
        change: (path, next) => onChange(withValue(input, path, next)),
        replace: onChange,
        text
      }}
    >
      <div
        ref={form}
        className='grid min-w-0 gap-5'
      >
        <FieldList nodes={first} />
        {more.length > 0 ? (
          <AdvancedActionFields
            label={t('moreOptions', { count: leavesOf(more).length })}
            open={isInMore}
          >
            <FieldList nodes={more} />
          </AdvancedActionFields>
        ) : null}
      </div>
    </FormStateContext>
  )
}

const leavesAndOptionalGroups = (nodes: readonly FieldNode[]): FieldNode[] =>
  nodes.flatMap(node => (node.children && !node.field.nullable ? leavesAndOptionalGroups(node.children) : [node]))

/** The form of a step with many fields: what is set beside the canvas, and all of it in a dialog. */
function WideForm({ focusField, focusRequest, ...props }: FormProps) {
  const t = useTranslations('managementSteps.form')
  const text = useManagementText()
  const values = useStepValues()
  const [draft, setDraft] = useState<Record<string, unknown> | null>(null)
  const { command, input, onChange } = props
  const title = text.title(command.uses) ?? command.label
  const requested = focusField ? focusRequest : undefined
  const [answered, setAnswered] = useState<unknown>(undefined)
  if (requested !== undefined && requested !== answered) {
    setAnswered(requested)
    setDraft(input)
  }
  const set = values(command, input)
  return (
    <div className='grid min-w-0 gap-4'>
      {set.length > 0 ? (
        <dl className='grid min-w-0 grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-4 gap-y-2 text-sm'>
          {set.map(({ field, label, parts }) => (
            <div
              key={field}
              className='contents'
            >
              <dt className='text-foreground-muted'>{label}</dt>
              <dd className='[overflow-wrap:anywhere]'>{parts.map(part => part.text).join('')}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className='text-sm text-foreground-muted'>{t('notSet')}</p>
      )}
      <Button
        type='button'
        variant='outline'
        className='w-fit'
        onClick={() => setDraft(input)}
      >
        <IconPencil aria-hidden />
        {t('edit')}
      </Button>
      <FormDialog
        open={draft !== null}
        onOpenChange={open => {
          if (!open) setDraft(null)
        }}
        size='5xl'
        title={title}
        description={text.about(command.uses)}
      >
        {draft ? (
          <DialogForm
            submitLabel={t('apply')}
            onSubmit={() => {
              onChange(draft)
              setDraft(null)
            }}
          >
            <Form
              command={command}
              input={draft}
              onChange={setDraft}
              focusField={focusField}
              focusRequest={focusRequest}
            />
          </DialogForm>
        ) : null}
      </FormDialog>
    </div>
  )
}

/**
 * The form of a management step, made from what is known about its fields. What earlier steps and the inputs of the
 * workflow offer comes from `AutomationInputContext` and `WorkflowInputDeclarationsContext`.
 */
export function GeneratedFields(props: FormProps) {
  return hasWideForm(props.command.uses) ? <WideForm {...props} /> : <Form {...props} />
}
