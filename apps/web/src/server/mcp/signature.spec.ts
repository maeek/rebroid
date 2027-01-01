import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { bodyOf, namedActions, type JsonSchema } from '@/server/public-api/named-actions'
import { namesMachine, schemaAt, signatureOf } from './signature'

const typeOf = (schema: z.ZodType) => signatureOf(z.toJSONSchema(schema, { io: 'input' }))

describe('the type that a schema is told as', () => {
  it('keeps limits, patterns, choices and what an array holds', () => {
    expect(typeOf(z.int().min(1).max(64))).toBe('int(1..64)')
    expect(typeOf(z.int().positive())).toBe('int(1..)')
    expect(typeOf(z.number().gt(0).lt(1))).toBe('number(>0)(<1)')
    expect(typeOf(z.int().multipleOf(4).min(4))).toBe('int(4..)(in steps of 4)')
    expect(typeOf(z.string().regex(/^a|b$/).max(9))).toBe('string(..9) /^a|b$/')
    expect(typeOf(z.array(z.enum(['a', 'b'])).max(3))).toBe('("a"|"b")[](..3)')
    expect(typeOf(z.array(z.array(z.int())).length(2))).toBe('int[][](2)')
    expect(typeOf(z.record(z.string(), z.boolean()))).toBe('{[key: string]: boolean}')
    expect(typeOf(z.uuid().nullable())).toBe('uuid|null')
  })

  it('tells what can be left out, the default, and the words beside the name of a field', () => {
    const body = z.object({
      name: z.string(),
      count: z.int().default(2).describe('How many.'),
      disk: z.object({ size: z.int().describe('In MiB.') }).describe('The first one.'),
      password: z.string().optional().meta({ writeOnly: true })
    })
    expect(typeOf(body)).toBe(
      [
        '{',
        ' name: string',
        ' count?: int = 2 // How many.',
        ' disk: { // The first one.',
        '  size: int // In MiB.',
        ' }',
        ' password?: string // Secret.',
        '}'
      ].join('\n')
    )
  })

  it('tells an object that is there twice once', () => {
    const port = z.object({ address: z.ipv4(), port: z.int().min(1).max(65_535), protocol: z.enum(['tcp', 'udp']) })
    expect(typeOf(z.object({ from: port, to: port.nullable() }))).toBe(
      '{ from: From, to: From|null }\nFrom = { address: ipv4, port: int(1..65535), protocol: "tcp"|"udp" }'
    )
  })

  it('finds the part that a path leads to', () => {
    const schema = z.toJSONSchema(z.object({ disks: z.array(z.object({ size: z.int().max(5) })) }))
    expect(signatureOf(schemaAt(schema, ['disks', 3, 'size'])!)).toBe('int(..5)')
    expect(schemaAt(schema, ['disks', 3, 'other'])).toBeUndefined()
  })
})

describe('what the actions take', () => {
  /** Everything in a schema that decides whether a value is valid, or that somebody wrote to prevent a mistake. */
  const factsOf = (root: JsonSchema) => {
    const facts: string[] = []
    const visit = (node: unknown) => {
      if (typeof node !== 'object' || node === null) return
      if (Array.isArray(node)) return node.forEach(visit)
      // An assistant sends a name there.
      if (namesMachine(node as JsonSchema)) return
      const schema = node as JsonSchema
      for (const limit of ['minimum', 'maximum', 'minLength', 'maxLength', 'minItems', 'maxItems'] as const) {
        const value = schema[limit]
        if (typeof value === 'number' && Math.abs(value) < Number.MAX_SAFE_INTEGER && !schema.format)
          facts.push(String(value))
      }
      if (schema.pattern && !schema.format) facts.push(`/${schema.pattern}/`)
      if (schema.format) facts.push(schema.format)
      if (schema.default !== undefined) facts.push(`= ${JSON.stringify(schema.default)}`)
      for (const value of schema.enum ?? []) facts.push(JSON.stringify(value))
      if (schema.const !== undefined) facts.push(JSON.stringify(schema.const))
      for (const [name, child] of Object.entries(schema.properties ?? {})) {
        const isOptional = !schema.required?.includes(name)
        facts.push(`${name}${isOptional ? '?' : ''}:`)
        if (typeof child === 'object' && child.description) facts.push(child.description.replace(/\s+/g, ' ').trim())
        visit(child)
      }
      for (const child of [schema.items, schema.anyOf, schema.oneOf, schema.additionalProperties, schema.propertyNames])
        visit(child)
      visit(Object.values(schema.$defs ?? {}))
    }
    visit(root)
    return [...new Set(facts)]
  }

  const bodies = namedActions.flatMap(action => {
    const body = bodyOf(action)
    return body ? [{ name: action.name, body }] : []
  })

  it('loses nothing of any body', () => {
    const lost = bodies.flatMap(({ name, body }) => {
      const type = signatureOf(body)
      return factsOf(body).flatMap(fact => (type.includes(fact) ? [] : [`${name}: ${fact}`]))
    })
    expect(lost).toEqual([])
  })

  it('takes less than half of the schema for the large ones', () => {
    for (const name of ['vm.create', 'vm.updateTuning', 'docker.editContainer', 'hostNetwork.update']) {
      const { body } = bodies.find(one => one.name === name)!
      expect(signatureOf(body).length, name).toBeLessThan(JSON.stringify(body).length / 2)
    }
  })
})
