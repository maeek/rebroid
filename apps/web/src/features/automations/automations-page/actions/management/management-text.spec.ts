import { workflowRunUses } from '@rebroid/core/automation/workflow-run-step'
import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { locales } from '@/i18n/locales'
import { managementSteps } from '@/server/public-api/steps/management-steps'
import { withIntl } from '@/test/intl-provider'
import { amountOf } from './amounts'
import { choicesOf, isRecord, plainSchema, propertiesOf, type Path, type Schema } from './management-schema'
import { useManagementText } from './management-text'
import type { ManagementField } from '@rebroid/core/automation/management/action'

type Said = { path: Path; field?: ManagementField; schema: Schema; explained: boolean }

const childOf = (field: ManagementField | undefined, key: string) =>
  field?.type === 'object' ? field.fields[key] : undefined

/** Every field that the form of a step can show, also those inside of lists and choices. */
const fieldsIn = (schema: Schema, root: Schema, path: Path, field?: ManagementField, depth = 0): Said[] => {
  // Some lists can have lists of the same kind inside, without an end.
  if (depth > 8) return []
  const variants = [schema.anyOf, schema.oneOf].flatMap(list => (Array.isArray(list) ? list : []))
  return [
    ...Object.entries(propertiesOf(schema)).flatMap(([key, property]) => {
      const own = plainSchema(property, root)
      const at = [...path, key]
      const inner = childOf(field, key)
      const described = [property, own].some(part => isRecord(part) && typeof part.description === 'string')
      return [
        { path: at, field: inner, schema: own, explained: described },
        ...fieldsIn(own, root, at, inner, depth + 1)
      ]
    }),
    ...[schema.items, ...variants].flatMap(part => fieldsIn(plainSchema(part, root), root, path, field, depth + 1))
  ]
}

/** What the API says about these is no more than their name says in the form. */
const saidByName = new RegExp(
  [
    /\.setAutostart enabled$/,
    /\.(?:getHardware|previewCleanUp) kind$/,
    / (?:start|autostart|force|used|update|limit|component|keyboardLayout|icon|sinceSeconds|sampleSeconds)$/,
    / (?:resources\.)?vcpus$/,
    / memoryLimits$/
  ]
    .map(({ source }) => source)
    .join('|')
)

/** These have a control of their own, with its own words for what is inside. */
const ownControls = /^(?:recipe\.disk|target|settings\.target)\./

/** An object is called after its kind, and what identifies it is inside of a picker that nobody reads. */
const isAsked = ({ path, field }: Said, objects: readonly string[]) =>
  Boolean(field) || !objects.some(name => path.join('.').startsWith(`${name}.`))

const objectsOf = (fields: Readonly<Record<string, ManagementField>>, before = ''): string[] =>
  Object.entries(fields).flatMap(([key, field]) => {
    if (field.type === 'resource') return [`${before}${key}`]
    return field.type === 'object' ? objectsOf(field.fields, `${before}${key}.`) : []
  })

describe.each(locales)('in %s', locale => {
  const textOf = () => renderHook(() => useManagementText(), { wrapper: withIntl(locale) }).result.current

  it('every step has its own name and says what it does', () => {
    const text = textOf()
    const names = new Map<string, string>()
    const missing: string[] = []
    for (const uses of [...managementSteps.keys(), workflowRunUses]) {
      const name = text.title(uses)
      if (!name || !text.about(uses) || names.has(name)) missing.push(`${uses} (${name})`)
      if (name) names.set(name, uses)
    }
    expect(missing).toEqual([])
  })

  it('every field has a name, every explained one an explanation, and every choice a word', () => {
    const text = textOf()
    const missing = new Set<string>()
    for (const [uses, { facts, schema }] of managementSteps) {
      const objects = objectsOf(facts.fields)
      const fields = { type: 'object', fields: facts.fields } as const
      for (const said of fieldsIn(schema, schema, [], fields)) {
        const { path, field } = said
        if (!isAsked(said, objects) || ownControls.test(path.join('.'))) continue
        const at = `${uses} ${path.join('.')}`
        const explained = said.explained && !saidByName.test(at) && !amountOf(path)
        if (!text.field(uses, path, field)) missing.add(`name: ${at}`)
        if (explained && field?.type !== 'resource' && !text.help(uses, path)) missing.add(`help: ${at}`)
        const choices = choicesOf(said.schema) ?? choicesOf(plainSchema(said.schema.items, schema)) ?? []
        for (const choice of choices)
          if (typeof choice === 'string' && !text.option(uses, path, choice)) missing.add(`choice: ${at} ${choice}`)
      }
    }
    expect([...missing]).toEqual([])
  })
})
