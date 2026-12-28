import { useTranslations } from 'next-intl'
import { asDynamicTranslator } from '@/i18n/dynamic-translator'
import { NumberField, SelectField, TextField } from './action-fields'
import { AdvancedActionFields } from './advanced-action-fields'
import { DurationField } from './duration-field'
import type {
  AutomationActionDefinition,
  AutomationActionEditorProps,
  AutomationActionMessageKey,
  AutomationActionTranslator
} from '../automation-action-definition'

interface FieldBase {
  name: string
  label: AutomationActionMessageKey
}

interface TextActionField extends FieldBase {
  kind: 'text'
  description?: AutomationActionMessageKey
  /** An example value, such as a path or an ID. It is the same in every language. */
  placeholder?: string
  multiline?: boolean
  code?: boolean
  /** Marks a value that is not an absolute path. */
  absolutePath?: boolean
}

/** Its limits are those of the command's schema. */
interface NumberActionField extends FieldBase {
  kind: 'number'
  default: number
  suffix?: string
}

/** Kept in milliseconds and edited in seconds. */
interface DurationActionField extends FieldBase {
  kind: 'duration'
  default: number
  min: number
  max: number
  /** Buttons for usual durations, in seconds. */
  presets?: number[]
  /** What a closed section says about a changed duration in it, given its `seconds`. "Custom timeout" if left out. */
  changed?: AutomationActionMessageKey
}

interface SelectActionField extends FieldBase {
  kind: 'select'
  default: string
  options: Readonly<Record<string, AutomationActionMessageKey>>
}

/** A choice between two sentences, kept as true or false. False unless the step says otherwise. */
interface BooleanActionField extends FieldBase {
  kind: 'boolean'
  no: AutomationActionMessageKey
  yes: AutomationActionMessageKey
}

type InputField = TextActionField | NumberActionField | DurationActionField | SelectActionField | BooleanActionField

/** Fields side by side, two in a row. */
interface FieldColumns {
  kind: 'columns'
  fields: readonly InputField[]
}

/** Fields in a closed section, for what is seldom changed. */
interface AdvancedFields {
  kind: 'advanced'
  label: AutomationActionMessageKey
  fields: readonly InputField[]
}

export type ActionField = InputField | FieldColumns | AdvancedFields

type InputFieldOf<Field> = Field extends { fields: readonly (infer Inner)[] } ? Inner : Field
type ValueOf<Field> = Field extends { kind: 'number' | 'duration' }
  ? number
  : Field extends { kind: 'boolean' }
    ? boolean
    : string

/** The input of a step with every field filled in, typed by the names and kinds of its fields. */
type ActionValues<Fields extends readonly ActionField[]> = {
  [
    Field in InputFieldOf<Fields[number]> as Field extends { name: infer Name extends string } ? Name : never
  ]: ValueOf<Field>
}

type EditorProps = Pick<AutomationActionEditorProps, 'input' | 'patchInput'>

const defaultOf = (field: InputField) => {
  if (field.kind === 'text') return ''
  return field.kind === 'boolean' ? false : field.default
}

/** What the step holds for a field, or the field's default when it holds nothing of that type. */
const valueOf = (field: InputField, input: Record<string, unknown>) => {
  const fallback = defaultOf(field)
  const value = input[field.name]
  return typeof value === typeof fallback ? value : fallback
}

const inputFields = (fields: readonly ActionField[]) =>
  fields.flatMap(field => ('fields' in field ? field.fields : [field]))

function ActionInput({ field, input, patchInput }: EditorProps & { field: InputField }) {
  const t = asDynamicTranslator(useTranslations('automationActions'))
  const { name } = field
  const label = t(field.label)
  const value = valueOf(field, input)
  const onChange = (next: unknown) => patchInput({ [name]: next })
  switch (field.kind) {
    case 'text': {
      const text = String(value)
      return (
        <TextField
          field={name}
          label={label}
          description={field.description && t(field.description)}
          placeholder={field.placeholder}
          multiline={field.multiline}
          className={field.code ? 'font-mono' : undefined}
          error={field.absolutePath && text && !text.startsWith('/') ? t('fields.absolutePath') : undefined}
          value={text}
          onChange={onChange}
        />
      )
    }
    case 'number':
      return (
        <NumberField
          field={name}
          label={label}
          suffix={field.suffix}
          value={Number(value)}
          onChange={onChange}
        />
      )
    case 'duration':
      return (
        <DurationField
          field={name}
          label={label}
          fallback={field.default}
          min={field.min}
          max={field.max}
          presets={field.presets}
          input={input}
          patchInput={patchInput}
        />
      )
    case 'select':
      return (
        <SelectField
          field={name}
          label={label}
          value={String(value)}
          options={Object.entries(field.options).map(([option, key]) => ({ value: option, label: t(key) }))}
          onChange={onChange}
        />
      )
    case 'boolean':
      return (
        <SelectField
          field={name}
          label={label}
          value={String(value)}
          options={[
            { value: 'false', label: t(field.no) },
            { value: 'true', label: t(field.yes) }
          ]}
          onChange={next => onChange(next === 'true')}
        />
      )
  }
}

function AdvancedInputs({ section, input, patchInput }: EditorProps & { section: AdvancedFields }) {
  const t = asDynamicTranslator(useTranslations('automationActions'))
  const durations = section.fields.filter(field => field.kind === 'duration')
  const changed = durations.flatMap(field => {
    const value = input[field.name]
    if (value === undefined || value === field.default) return []
    if (!field.changed) return [t('fields.customTimeout')]
    return typeof value === 'number' ? [t(field.changed, { seconds: value / 1000 })] : []
  })
  // A duration that is out of range must not hide in a closed section.
  const outOfRange = durations.some(field => {
    const value = input[field.name]
    return typeof value === 'number' && (value < field.min || value > field.max)
  })
  return (
    <AdvancedActionFields
      label={t(section.label)}
      summary={changed.join(', ') || undefined}
      open={outOfRange}
    >
      {section.fields.map(field => (
        <ActionInput
          key={field.name}
          field={field}
          input={input}
          patchInput={patchInput}
        />
      ))}
    </AdvancedActionFields>
  )
}

function ActionFields({ field, input, patchInput }: EditorProps & { field: ActionField }) {
  if (field.kind === 'advanced') {
    return (
      <AdvancedInputs
        section={field}
        input={input}
        patchInput={patchInput}
      />
    )
  }
  if (field.kind === 'columns') {
    return (
      <div className='grid grid-cols-2 gap-3'>
        {field.fields.map(inner => (
          <ActionInput
            key={inner.name}
            field={inner}
            input={input}
            patchInput={patchInput}
          />
        ))}
      </div>
    )
  }
  return (
    <ActionInput
      field={field}
      input={input}
      patchInput={patchInput}
    />
  )
}

/**
 * A step whose editor is a list of fields. Each default is said once, on its field: a new step starts with it, a
 * step without the value gets it, and the summary and the editor show it. A step that needs more than fields
 * writes an `Editor` of its own.
 */
export const createFieldsAction = <const Fields extends readonly ActionField[]>({
  fields,
  intro,
  summary,
  ...options
}: Pick<AutomationActionDefinition, 'uses' | 'iconKey'> & {
  fields: Fields
  /** A sentence above the fields. */
  intro?: AutomationActionMessageKey
  summary: (values: ActionValues<Fields>, t: AutomationActionTranslator) => string
}): AutomationActionDefinition => {
  const inputs = inputFields(fields)
  const complete = (input: Record<string, unknown>) =>
    Object.fromEntries(inputs.map(field => [field.name, valueOf(field, input)]))
  function FieldsEditor({ input, patchInput }: EditorProps) {
    const t = asDynamicTranslator(useTranslations('automationActions'))
    return (
      <div className='grid gap-4'>
        {intro ? <p className='text-sm text-foreground-muted'>{t(intro)}</p> : null}
        {fields.map((field, index) => (
          <ActionFields
            key={index}
            field={field}
            input={input}
            patchInput={patchInput}
          />
        ))}
      </div>
    )
  }
  return {
    ...options,
    defaultInput: () => complete({}),
    normalizeInput: complete,
    // `complete` fills in every field with a value of its kind, which is what the type says.
    summary: (input, t) => summary(complete(input) as ActionValues<Fields>, t),
    Editor: FieldsEditor
  }
}
