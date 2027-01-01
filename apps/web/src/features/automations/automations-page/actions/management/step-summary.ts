import { useCallback, useMemo } from 'react'
import { fieldReference, fieldText } from '@rebroid/core/automation/command-registry'
import { renderText, textPlaceholders } from '@rebroid/core/automation/text-template'
import { cutText } from '@rebroid/core/text/cut-text'
import { useTranslations } from 'next-intl'
import { asDynamicTranslator } from '@/i18n/dynamic-translator'
import { useFormatters } from '@/lib/use-formatters'
import { refName } from '@/shared/ui/resource-picker/use-workflow-resources'
import { workflowInputKey } from '../../steps/value-ref/workflow-input-key'
import { amountOf, neverValueOf, shownAmount } from './amounts'
import {
  choicesOf,
  fieldsOf,
  formOf,
  isRecord,
  leavesOf,
  plainSchema,
  propertiesOf,
  requiredOf,
  valueAt,
  wordOf,
  type FieldNode,
  type Schema,
  type Values
} from './management-schema'
import { useManagementText, type ManagementText } from './management-text'
import type { AutomationStepForm } from '../../editor/step-form'
import type { WorkflowCommand } from '@/shared/contracts/workflow-steps'
import type { ManagedRef } from '@rebroid/core/automation/management/action'

/** A piece of a value on a card. A bound one is drawn as a token. */
export type SummaryPart = { text: string; bound?: true }
type SummaryValue = { field: string; label: string; parts: SummaryPart[] }

/** The second and the third line of a card. The first is the name of the step, or its title. */
export type StepSummary = {
  /** What the step is about. */
  object: SummaryPart[] | null
  /** Up to two values, each with the name of its field. */
  values: SummaryValue[]
}

const inputOf = (step: AutomationStepForm): Values => {
  if (step.kind !== 'action') return {}
  try {
    const input: unknown = JSON.parse(step.withJson || '{}')
    return isRecord(input) ? input : {}
  } catch {
    return {}
  }
}

const refusesEmpty = ({ minLength, pattern }: Schema) =>
  (typeof minLength === 'number' && minLength > 0) ||
  (typeof pattern === 'string' && !new RegExp(pattern, 'u').test(''))

const isBlank = (value: unknown, schema: Schema) => value === undefined || (value === '' && refusesEmpty(schema))

/** A disk says where it comes from first, and then needs more for that. */
const isWholeDisk = (disk: unknown) => {
  if (!isRecord(disk)) return true
  const needed = {
    new: ['poolUuid', 'sizeBytes', 'format'],
    clone: ['poolUuid', 'from', 'mode'],
    existing: ['poolUuid', 'volume']
  }[String(disk.kind)]
  return needed?.every(key => disk[key] !== undefined) ?? true
}

const missingIn = (nodes: readonly FieldNode[], values: Values): FieldNode[] =>
  nodes.flatMap(node => {
    const { path, field, schema, required, children } = node
    const value = valueAt(values, path)
    if (value === null && field.nullable) return []
    // What is inside an object counts once somebody began to fill it in, or when the step needs the object.
    if (children) {
      if (isRecord(value) || (required && !field.nullable)) return missingIn(children, values)
      return required ? [node] : []
    }
    if (path.at(-1) === 'disk' && !isWholeDisk(value)) return [node]
    return required && isBlank(value, schema) ? [node] : []
  })

/** Required fields that have no value yet. A field inside an object is named with its path, such as `recipe.name`. */
export const missingValues = (step: AutomationStepForm, command: WorkflowCommand): { field: string }[] => {
  const input = inputOf(step)
  if (fieldsOf(command)) return missingIn(formOf(command), input).map(({ path }) => ({ field: path.join('.') }))
  // It needs one of the two, which its schema cannot say.
  if (command.uses === 'android.installApk')
    return input.apkId || input.newestOf ? [] : [{ field: input.newestOf === undefined ? 'apkId' : 'newestOf' }]
  const root = command.inputSchema
  const properties = propertiesOf(root)
  return requiredOf(root)
    .filter((key): key is string => typeof key === 'string')
    .filter(key => isBlank(input[key], plainSchema(properties[key], root)))
    .map(field => ({ field }))
}

const longest = 60
const listed = 3

type Words = {
  text: ManagementText
  form: (key: string) => string
  value: (key: string) => string
  more: (count: number) => string
  unit: (key: string) => string
  number: (value: number) => string
}

const refText = (value: unknown) => (isRecord(value) ? refName(value as ManagedRef) : '')

const bindingParts = (value: unknown, words: Words): SummaryPart[] | undefined => {
  const input = workflowInputKey(value)
  if (input) return [{ text: input, bound: true }]
  const ref = fieldReference(value)
  if (ref)
    return [
      {
        text:
          ref.source === 'stepOutput'
            ? `${ref.stepId} → ${ref.outputKey}`
            : words.value(`runValue.${ref.key.replace('.', '_')}`),
        bound: true
      }
    ]
  const template = fieldText(value)
  if (typeof template !== 'string') return undefined
  // Splits at the values, which are the only parts that a run knows.
  const parts: SummaryPart[] = []
  let rest = template
  for (const placeholder of textPlaceholders(template)) {
    const at = rest.indexOf(placeholder.source)
    if (at > 0) parts.push({ text: renderText(rest.slice(0, at), () => '') })
    const name = placeholder.source.slice(1, -1)
    const isOfRun = placeholder.ref?.source === 'runContext'
    parts.push({ text: isOfRun ? words.value(`runValue.${name.replace('.', '_')}`) : name, bound: true })
    rest = rest.slice(at + placeholder.source.length)
  }
  if (rest) parts.push({ text: renderText(rest, () => '') })
  return parts
}

const diskWords: Readonly<Record<string, string>> = { new: 'diskNew', clone: 'diskClone', existing: 'diskExisting' }

/** A value that is no reference, as people read it. */
const plainText = (node: FieldNode, value: unknown, uses: string, words: Words): string => {
  const { text } = words
  const { path, schema } = node
  if (value === null) return text.none(uses, path)
  if (value === neverValueOf(uses, path)) return text.none(uses, ['never'])
  // A step that is stored already can hold the word.
  if (typeof value === 'boolean' || (node.field.type === 'boolean' && typeof value === 'string'))
    return text.option(uses, path, String(value)) ?? words.form(isOff(value) ? 'off' : 'on')
  const word = choicesOf(schema) && wordOf(value)
  if (word) return text.option(uses, path, word) ?? word
  if (typeof value === 'number') {
    const amount = amountOf(path)
    return amount ? `${words.number(shownAmount(value, amount))} ${words.unit(amount.unit)}` : words.number(value)
  }
  if (typeof value === 'string') return value === 'own' ? words.form('disksOwn') : cutText(value.trim(), longest)
  if (Array.isArray(value)) {
    const names = value.map(item => (isRecord(item) ? refName(item as ManagedRef) : String(item))).filter(Boolean)
    if (names.length < value.length) return words.number(value.length)
    const shown = names.slice(0, listed).join(', ')
    return names.length > listed ? `${shown} ${words.more(names.length - listed)}` : shown
  }
  if (!isRecord(value)) return ''
  if (path.at(-1) === 'disk') return words.form(diskWords[String(value.kind)] ?? 'notSet')
  if (path.at(-1) === 'cdrom') return wordOf(value.volume) ?? ''
  if (node.field.type === 'union') return refText(value)
  return Object.keys(value).slice(0, listed).join(', ')
}

const partsOf = (node: FieldNode, value: unknown, uses: string, words: Words): SummaryPart[] => {
  const bound = bindingParts(value, words)
  if (bound) return bound
  if (node.field.type === 'resource' && isRecord(value)) return [{ text: refText(value) }]
  if (node.field.type === 'resource' && Array.isArray(value)) {
    const parts = value.map(item => bindingParts(item, words)?.[0] ?? { text: refText(item) })
    return parts
      .slice(0, listed)
      .flatMap((part, index) => (index > 0 ? [{ text: ', ' }, part] : [part]))
      .concat(parts.length > listed ? [{ text: ` ${words.more(parts.length - listed)}` }] : [])
  }
  return [{ text: plainText(node, value, uses, words) }]
}

const useWords = (): Words => {
  const t = useTranslations('managementSteps')
  const text = useManagementText()
  const format = useFormatters()
  return useMemo(() => {
    const say = asDynamicTranslator(t)
    return {
      text,
      form: key => say(`form.${key}`),
      value: key => say(`value.${key}`),
      more: count => t('summary.more', { count }),
      unit: key => say(`unit.${key}`),
      number: format.number
    }
  }, [format, t, text])
}

const isOff = (value: unknown) => value === false || value === 'false'
const isSet = (value: unknown) => value !== undefined && value !== '' && value !== false

const valuesOf = (command: WorkflowCommand, input: Values, words: Words): (SummaryValue & { node: FieldNode })[] => {
  const ofLeaf = (node: FieldNode) => {
    const value = valueAt(input, node.path)
    // No is worth a word where it asks for something, as a filter does.
    const isAnswer = command.management?.reads === true && node.field.type === 'boolean' && isOff(value)
    if (!isSet(value) && !isAnswer) return []
    const label = words.text.field(command.uses, node.path, node.field) ?? node.path.at(-1) ?? ''
    const parts = partsOf(node, value, command.uses, words).filter(({ text }) => text)
    return parts.length > 0 ? [{ node, field: node.path.join('.'), label, parts }] : []
  }
  return leavesOf(formOf(command)).flatMap(ofLeaf)
}

/** Every value that is set in a management step, with the name of its field. */
export const useStepValues = () => {
  const words = useWords()
  return useCallback(
    (command: WorkflowCommand, input: Values): SummaryValue[] => valuesOf(command, input, words),
    [words]
  )
}

const createsNamed = (uses: string) => /\.(?:create|add|import|build)[A-Z]?[A-Za-z]*$/.test(uses)

/** `stepSummary` in the active language. */
export const useStepSummary = () => {
  const words = useWords()
  return useCallback(
    (step: AutomationStepForm, command: WorkflowCommand | undefined): StepSummary => {
      if (!command || !fieldsOf(command)) return { object: null, values: [] }
      const all = valuesOf(command, inputOf(step), words)
      // A step that makes something is about the new thing, and only then about where it goes.
      const isNamed = ({ field }: SummaryValue) => field === 'name'
      const isObject = ({ node }: { node: FieldNode }) =>
        node.field.type === 'resource' && (node.required || node.field.many === true)
      const object = (createsNamed(command.uses) ? all.find(isNamed) : undefined) ?? all.find(isObject) ?? null
      const rest = all.filter(item => item !== object)
      const ranked = [...rest.filter(({ node }) => node.required), ...rest.filter(({ node }) => !node.required)]
      return {
        object: object?.parts ?? null,
        values: ranked.slice(0, 2).map(({ field, label, parts }) => ({ field, label, parts }))
      }
    },
    [words]
  )
}
