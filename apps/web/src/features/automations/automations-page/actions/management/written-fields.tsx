'use client'

import { useId, type ReactNode } from 'react'
import { IconPlus, IconTrash } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { Switch } from '@/components/ui/switch'
import { amountOf } from './amounts'
import { useFormState } from './form-context'
import {
  acceptsNull,
  blankOf,
  choicesOf,
  isRecord,
  plainSchema,
  propertiesOf,
  requiredOf,
  without,
  wordOf,
  type Path,
  type Schema
} from './management-schema'
import {
  ChoiceControl,
  JsonControl,
  LinesControl,
  NumberControl,
  NumbersControl,
  SpecialValue,
  TextControl,
  useNumberIssue
} from './plain-fields'

/**
 * The parts of a step that take no value from elsewhere: lists, tables of names and values, and what is inside them.
 * They are drawn from their schema.
 */
type WrittenProps = {
  path: Path
  schema: Schema
  value: unknown
  onChange: (next: unknown) => void
}

const multilineFrom = 1024

/** A field with its label. A value that can be empty says what that means. */
export function WrittenField({
  path,
  schema: given,
  value,
  onChange,
  required,
  error
}: WrittenProps & { required: boolean; error?: string }) {
  const { command, root, text } = useFormState()
  const numberIssue = useNumberIssue()
  const schema = plainSchema(given, root)
  const nullable = acceptsNull(given)
  const label = text.field(command.uses, path) ?? path.at(-1) ?? ''
  const description = text.help(command.uses, path)
  const amount = amountOf(path)
  if (schema.type === 'object' && Object.keys(propertiesOf(schema)).length > 0)
    return (
      <WrittenGroup
        label={label}
        description={description}
        on={isRecord(value)}
        canBeOff={nullable || !required}
        onToggle={on => onChange(on ? blankOf(schema, root) : offValue(nullable))}
      >
        <WrittenObject
          path={path}
          schema={schema}
          value={value}
          onChange={onChange}
        />
      </WrittenGroup>
    )
  if (schema.type === 'boolean')
    return (
      <FormField
        layout='horizontal'
        label={label}
        description={description}
      >
        <Switch
          checked={value === true}
          onCheckedChange={onChange}
        />
      </FormField>
    )
  return (
    <div
      className='grid min-w-0 gap-2'
      data-wide={isWide(schema) || undefined}
    >
      <FormField
        layout='vertical'
        label={label}
        description={description}
        required={required && !nullable}
        error={error ?? numberIssue(value, schema, amount)}
      >
        <WrittenControl
          path={path}
          schema={schema}
          value={value}
          onChange={next => onChange(next === undefined && nullable ? null : next)}
        />
      </FormField>
      {nullable && required ? (
        <SpecialValue
          label={text.none(command.uses, path)}
          checked={value === null}
          onChange={checked => onChange(checked ? null : blankOf(schema, root))}
        />
      ) : null}
    </div>
  )
}

const offValue = (nullable: boolean) => (nullable ? null : undefined)

/** Lists of objects and free text take the whole width of a form in columns. */
const isWide = (schema: Schema) => schema.type === 'array' || (schema.type === 'object' && !choicesOf(schema))

/** An object inside a list, which can be left out where it does not have to be there. */
function WrittenGroup({
  label,
  description,
  on,
  canBeOff,
  onToggle,
  children
}: {
  label: string
  description?: string
  on: boolean
  canBeOff: boolean
  onToggle: (on: boolean) => void
  children: ReactNode
}) {
  return (
    <div
      role='group'
      aria-label={label}
      data-wide
      className='grid min-w-0 gap-3'
    >
      {canBeOff ? (
        <FormField
          layout='horizontal'
          label={label}
          description={description}
        >
          <Switch
            checked={on}
            onCheckedChange={onToggle}
          />
        </FormField>
      ) : (
        <p className='text-sm font-medium'>{label}</p>
      )}
      {on || !canBeOff ? (
        <div className='grid min-w-0 gap-4 border-l border-surface-border/60 pl-3'>{children}</div>
      ) : null}
    </div>
  )
}

/** The fields of an object, each from its schema. */
function WrittenObject({ path, schema, value, onChange }: WrittenProps) {
  const required = requiredOf(schema)
  const values = isRecord(value) ? value : {}
  return Object.entries(propertiesOf(schema)).map(([key, property]) => (
    <WrittenField
      key={key}
      path={[...path, key]}
      schema={isRecord(property) ? property : {}}
      value={values[key]}
      required={required.includes(key)}
      onChange={next => {
        onChange(next === undefined ? without(values, key) : { ...values, [key]: next })
      }}
    />
  ))
}

/** The control of a value, without its label. */
export function WrittenControl({ path, schema, value, onChange, ...attributes }: WrittenProps) {
  const { command, root, text } = useFormState()
  const t = useTranslations('managementSteps.form')
  const choices = choicesOf(schema)
  if (choices)
    return (
      <ChoiceControl
        {...attributes}
        choices={choices.map(choice => ({
          value: String(choice),
          label: text.option(command.uses, path, String(choice)) ?? String(choice)
        }))}
        value={wordOf(value)}
        placeholder={t('notSet')}
        onChange={next => onChange(choices.find(choice => String(choice) === next))}
      />
    )
  if (schema.type === 'number' || schema.type === 'integer')
    return (
      <NumberControl
        {...attributes}
        value={value}
        schema={schema}
        amount={amountOf(path)}
        onChange={onChange}
      />
    )
  if (schema.type === 'string')
    return (
      <TextControl
        {...attributes}
        multiline={typeof schema.maxLength === 'number' && schema.maxLength > multilineFrom}
        value={typeof value === 'string' ? value : ''}
        onChange={onChange}
      />
    )
  if (schema.type === 'array') {
    const items = plainSchema(schema.items, root)
    if (items.type === 'object')
      return (
        <EntriesControl
          path={path}
          schema={items}
          value={value}
          onChange={onChange}
        />
      )
    if (items.type === 'integer' || items.type === 'number')
      return (
        <NumbersControl
          {...attributes}
          value={value}
          onChange={onChange}
        />
      )
    const words = choicesOf(items)
    if (words)
      return (
        <WordsControl
          words={words.map(String)}
          path={path}
          value={value}
          onChange={onChange}
        />
      )
    return (
      <LinesControl
        {...attributes}
        value={value}
        onChange={onChange}
      />
    )
  }
  const inner = plainSchema(schema.additionalProperties, root)
  if (schema.type === 'object' && (inner.type === 'string' || inner.type === 'boolean'))
    return (
      <RecordControl
        names={choicesOf(plainSchema(schema.propertyNames, root))?.map(String)}
        isSwitch={inner.type === 'boolean'}
        value={value}
        onChange={onChange}
      />
    )
  return (
    <JsonControl
      {...attributes}
      value={value}
      onChange={onChange}
    />
  )
}

/** A few words of a fixed set. */
function WordsControl({ words, path, value, onChange }: Omit<WrittenProps, 'schema'> & { words: readonly string[] }) {
  const { command, text } = useFormState()
  const chosen = Array.isArray(value) ? value : []
  return (
    <div
      role='group'
      aria-label={text.field(command.uses, path)}
      className='flex flex-wrap gap-x-4 gap-y-2'
    >
      {words.map(word => (
        <SpecialValue
          key={word}
          label={text.option(command.uses, path, word) ?? word}
          checked={chosen.includes(word)}
          onChange={checked => {
            const next = words.filter(item => (item === word ? checked : chosen.includes(item)))
            onChange(next.length > 0 ? next : undefined)
          }}
        />
      ))}
    </div>
  )
}

/** A list of objects, one frame for each. */
function EntriesControl({ path, schema, value, onChange }: WrittenProps) {
  const { root } = useFormState()
  const t = useTranslations('managementSteps.form')
  const entries: readonly unknown[] = Array.isArray(value) ? value : []
  const set = (next: readonly unknown[]) => onChange(next.length > 0 ? next : undefined)
  return (
    <div className='grid w-full min-w-0 gap-3'>
      {entries.map((entry, index) => (
        <div
          key={index}
          role='group'
          aria-label={t('entry', { number: index + 1 })}
          className='grid min-w-0 gap-4 rounded-control border border-surface-border/60 p-3'
        >
          <div className='-my-1 flex items-center justify-between gap-2'>
            <span className='text-xs font-medium text-foreground-muted'>{t('entry', { number: index + 1 })}</span>
            <Button
              type='button'
              variant='ghost'
              size='icon-sm'
              aria-label={t('removeEntry', { number: index + 1 })}
              onClick={() => set(entries.filter((_, position) => position !== index))}
            >
              <IconTrash aria-hidden />
            </Button>
          </div>
          <WrittenObject
            path={path}
            schema={schema}
            value={entry}
            onChange={next => set(entries.map((item, position) => (position === index ? next : item)))}
          />
        </div>
      ))}
      <Button
        type='button'
        variant='outline'
        size='sm'
        className='w-fit'
        onClick={() => set([...entries, blankOf(schema, root)])}
      >
        <IconPlus aria-hidden />
        {t('addEntry')}
      </Button>
    </div>
  )
}

/** Names with a value each. A fixed set of names is chosen from, and any other is typed. */
function RecordControl({
  names,
  isSwitch,
  value,
  onChange
}: {
  names?: readonly string[]
  isSwitch: boolean
  value: unknown
  onChange: (next: unknown) => void
}) {
  const { text } = useFormState()
  const t = useTranslations('managementSteps.form')
  const pickerId = useId()
  const rows = Object.entries(isRecord(value) ? value : {})
  const set = (next: readonly (readonly [string, unknown])[]) =>
    onChange(next.length > 0 ? Object.fromEntries(next) : undefined)
  const replace = (index: number, row: readonly [string, unknown]) =>
    set(rows.map((item, position) => (position === index ? row : item)))
  const left = names?.filter(name => !rows.some(([known]) => known === name)) ?? []
  const blank = isSwitch ? true : ''
  return (
    <div className='grid w-full min-w-0 gap-2'>
      {rows.map(([name, item], index) => (
        // By its place, because the name is what people type in it.
        <div
          key={index}
          className='flex min-w-0 items-center gap-2'
        >
          {names ? (
            <span className='min-w-0 flex-1 text-sm [overflow-wrap:anywhere]'>{text.permission(name)}</span>
          ) : (
            <Input
              aria-label={t('key')}
              placeholder={t('key')}
              value={name}
              autoCapitalize='none'
              spellCheck={false}
              className='min-w-0 flex-1 font-mono'
              onChange={event => {
                const next = event.target.value
                if (!rows.some(([known], position) => known === next && position !== index))
                  replace(index, [next, item])
              }}
            />
          )}
          {isSwitch ? (
            <Switch
              aria-label={names ? text.permission(name) : name}
              checked={item === true}
              onCheckedChange={checked => replace(index, [name, checked])}
            />
          ) : (
            <Input
              aria-label={t('value')}
              placeholder={t('value')}
              value={typeof item === 'string' ? item : ''}
              autoCapitalize='none'
              spellCheck={false}
              className='min-w-0 flex-[2]'
              onChange={event => replace(index, [name, event.target.value])}
            />
          )}
          <Button
            type='button'
            variant='ghost'
            size='icon-sm'
            aria-label={t('removeEntry', { number: index + 1 })}
            onClick={() => set(rows.filter((_, position) => position !== index))}
          >
            <IconTrash aria-hidden />
          </Button>
        </div>
      ))}
      {names && left.length > 0 ? (
        <SingleSelectCombobox
          // A new one after each pick, so that it is empty for the next.
          key={rows.length}
          id={pickerId}
          aria-label={t('addEntry')}
          placeholder={t('addEntry')}
          options={left.map(name => ({ value: name, label: text.permission(name) }))}
          value=''
          onValueChange={name => set([...rows, [name, blank]])}
        />
      ) : null}
      {names ? null : (
        <Button
          type='button'
          variant='outline'
          size='sm'
          className='w-fit'
          disabled={rows.some(([name]) => name === '')}
          onClick={() => set([...rows, ['', blank]])}
        >
          <IconPlus aria-hidden />
          {t('addEntry')}
        </Button>
      )}
    </div>
  )
}
