import 'server-only'
import { z } from 'zod'
import { assistantActionsOf } from './assistant-rule'
import { publicOperations } from './registry'
import type { AssistantAction } from './operation'

export type Operation = (typeof publicOperations)[number]
export type NamedAction = AssistantAction & { name: string; op: Operation }

/** What the public API can do, under the names that AI assistants and workflows use. */
export const namedActions: readonly NamedAction[] = publicOperations.flatMap((op: Operation) =>
  assistantActionsOf(op).flatMap(action => (action.name ? [{ ...action, name: action.name, op }] : []))
)

export const actionByName: ReadonlyMap<string, NamedAction> = new Map(namedActions.map(action => [action.name, action]))

export type JsonSchema = z.core.JSONSchema.BaseSchema

export const schemaOf = (schema: z.ZodType): JsonSchema =>
  z.toJSONSchema(schema, { target: 'draft-2020-12', io: 'input' })

const accepts = (schema: z.core.JSONSchema._JSONSchema | undefined, value: unknown) =>
  typeof schema === 'object' && (schema.const === value || Boolean(schema.enum?.includes(value as string)))

export const without = (schema: JsonSchema, hides: (field: string) => boolean): JsonSchema => ({
  ...schema,
  properties: Object.fromEntries(Object.entries(schema.properties ?? {}).filter(([field]) => !hides(field))),
  required: schema.required?.filter(field => !hides(field))
})

/** The body without what the name of the action already says. */
export const bodyOf = ({ op, when = {} }: NamedAction) => {
  if (!op.body) return undefined
  const fixed = Object.entries(when)
  let schema = schemaOf(op.body)
  const branches = (schema.oneOf ?? schema.anyOf)?.filter(
    (branch): branch is JsonSchema =>
      typeof branch === 'object' && fixed.every(([field, value]) => accepts(branch.properties?.[field], value))
  )
  if (fixed.length > 0 && branches?.length === 1) schema = { ...branches[0], $defs: schema.$defs }
  return schema.properties ? without(schema, field => field in when) : schema
}

/** Whether the body can be left out. */
export const takesNoBody = ({ op, when }: NamedAction) => !when && Boolean(op.body?.safeParse(undefined).success)

export const paramsOf = ({ path }: Pick<Operation, 'path'>) =>
  Array.from(path.matchAll(/\{(\w+)\}/g), ([, name]) => name)
