import { expect, it } from 'vitest'
import { z } from 'zod'
import { assistantActionsOf } from './assistant-rule'
import { publicOperations } from './registry'

type Schema = z.core.JSONSchema.JSONSchema

/** Without the names of components, every schema is written out in its place. */
const withoutNames = z.registry<z.core.GlobalMeta>()
const schemaOf = (response: z.ZodType) =>
  z.toJSONSchema(response, { io: 'output', metadata: withoutNames, unrepresentable: 'any' }) as Schema

const optionsOf = (schema: Schema): Schema[] => {
  const options = (schema.anyOf ?? schema.oneOf) as Schema[] | undefined
  if (options) return options.flatMap(optionsOf)
  return schema.type === 'array' ? optionsOf(schema.items as Schema) : [schema]
}

const hasField = (schema: Schema, [field, ...rest]: string[]): boolean =>
  optionsOf(schema).some(({ properties }) => {
    const found = properties?.[field] as Schema | undefined
    return found !== undefined && (rest.length === 0 || hasField(found, rest))
  })

/** What the fields are of: one item of a list or of a page, or the whole answer. */
const describedPart = (schema: Schema) => (schema.properties?.items as Schema | undefined) ?? schema

it('says for every read of an assistant what its short answer has', () => {
  const problems = publicOperations.flatMap(op => {
    if (op.method !== 'GET') return []
    const response = describedPart(schemaOf(op.response))
    return assistantActionsOf(op).flatMap(({ name, short = [] }) => {
      if (!name) return []
      if (short.length === 0) return [`${name} has no short fields`]
      return short
        .filter(field => !hasField(response, field.split('.')))
        .map(field => `${name} does not answer with ${field}`)
    })
  })
  expect(problems).toEqual([])
})
