import type { z } from 'zod'

/**
 * Writes a JSON Schema as a type, as TypeScript would, in about a third of the tokens. Nothing that decides whether a
 * value is valid is lost: units and descriptions, limits, patterns, defaults and what can be left out.
 */

type Schema = z.core.JSONSchema.BaseSchema
type Node = z.core.JSONSchema._JSONSchema

/** What stands at the top of an answer with types. */
export const notation =
  '`?` can be left out, `= x` is the default, `(1..64)` is a length, a range or a number of items, and a pattern is between slashes.'

const isSchema = (node: unknown): node is Schema => typeof node === 'object' && node !== null && !Array.isArray(node)

/** The bounds that only say that a number is a safe integer. */
const bound = (value: unknown) =>
  typeof value === 'number' && Math.abs(value) < Number.MAX_SAFE_INTEGER ? String(value) : ''

const range = (least: unknown, most: unknown) => {
  const [low, high] = [bound(least), bound(most)]
  if (low === '' && high === '') return ''
  return low === high ? `(${low})` : `(${low}..${high})`
}

const numberType = ({ type, minimum, maximum, exclusiveMinimum, exclusiveMaximum, multipleOf }: Schema) => {
  const isWhole = type === 'integer'
  const over = typeof exclusiveMinimum === 'number' ? exclusiveMinimum : undefined
  // A whole number over 0 is one from 1.
  const limits = range(isWhole && over !== undefined ? over + 1 : minimum, maximum)
  return [
    isWhole ? 'int' : 'number',
    limits,
    !isWhole && over !== undefined ? `(>${over})` : '',
    typeof exclusiveMaximum === 'number' ? `(<${exclusiveMaximum})` : '',
    multipleOf ? `(in steps of ${multipleOf})` : ''
  ].join('')
}

const stringType = ({ format, pattern, minLength, maxLength }: Schema) => {
  if (format) return String(format)
  const limits = range(minLength, maxLength)
  return `string${limits}${pattern ? ` /${pattern}/` : ''}`
}

const withoutNull = (branches: readonly Node[]) =>
  branches.filter((branch): branch is Schema => isSchema(branch) && branch.type !== 'null')

const machineKinds = ['device', 'virtual-machine', 'container-workspace', 'container']
const kindOf = (branch: Node) =>
  isSchema(branch) && isSchema(branch.properties?.kind) ? branch.properties.kind.const : undefined

/** Whether this is the object by which the API names a machine. An assistant sends a name or an id instead. */
export const namesMachine = (node: Node): boolean => {
  const branches = isSchema(node) ? (node.oneOf ?? node.anyOf) : undefined
  return Boolean(branches) && machineKinds.every(kind => branches!.some(branch => kindOf(branch) === kind))
}

const definitionName = (reference: string) =>
  (reference.split('/').at(-1) ?? '').replace(/(?:Input|Change)?Dto$/, '').replace(/\W/g, '') || 'Value'

/** Longer than this, an object that is there twice gets a name. */
const worthName = 60
const longestLine = 100

/** The text of a schema, with the types that it uses more than once below it. */
export const signatureOf = (root: Node) => {
  const definitions = isSchema(root) ? ((root.$defs ?? {}) as Record<string, Node>) : {}
  const resolved = (node: Node): Node => {
    const reference = isSchema(node) ? node.$ref : undefined
    return reference ? (definitions[reference.split('/').at(-1) ?? ''] ?? true) : node
  }

  /** How often each object is there, with the name that a repeated one gets. */
  const uses = new Map<string, { times: number; name: string }>()
  const visited = new Set<Node>()
  const count = (node: Node, name: string) => {
    if (!isSchema(node)) return
    const target = resolved(node)
    if (isSchema(target) && target.properties) {
      const text = JSON.stringify(target.properties)
      const known = uses.get(text)
      uses.set(text, {
        times: (known?.times ?? 0) + 1,
        name: known?.name ?? (node.$ref ? definitionName(node.$ref) : name[0].toUpperCase() + name.slice(1))
      })
      // Also ends a type that holds itself.
      if (known) return
    }
    if (!isSchema(target) || visited.has(target)) return
    visited.add(target)
    for (const [key, child] of Object.entries(target.properties ?? {})) count(child, key)
    for (const child of [...(target.anyOf ?? []), ...(target.oneOf ?? [])]) count(child, name)
    if (isSchema(target.items)) count(target.items, name)
    if (isSchema(target.additionalProperties)) count(target.additionalProperties, name)
  }
  count(root, 'body')

  const named = new Map<string, string>()
  const shared = new Map<string, string>()

  const branchesOf = (branches: readonly Node[], indent: string) => {
    const types = withoutNull(branches).map(branch => typeOf(branch, indent))
    const hasNull = types.length < branches.length
    return [...new Set([...types, ...(hasNull ? ['null'] : [])])].join('|')
  }

  const objectOf = (schema: Schema, indent: string): string => {
    const text = JSON.stringify(schema.properties)
    const use = uses.get(text)
    if (!use || use.times < 2 || text.length < worthName) return fieldsOf(schema, indent)
    const known = named.get(text)
    if (known) return known
    const taken = new Set(named.values())
    let name = use.name
    for (let suffix = 2; taken.has(name); suffix++) name = use.name + suffix
    named.set(text, name)
    shared.set(name, fieldsOf(schema, ''))
    return name
  }

  function typeOf(node: Node, indent: string): string {
    const schema = resolved(node)
    if (!isSchema(schema)) return 'any'
    if (namesMachine(schema)) return 'Machine'
    if (schema.const !== undefined) return JSON.stringify(schema.const)
    if (schema.enum) return schema.enum.map(value => JSON.stringify(value)).join('|')
    const branches = schema.oneOf ?? schema.anyOf
    if (branches) return branchesOf(branches, indent)
    if (schema.type === 'array') {
      const item = isSchema(schema.items) ? typeOf(schema.items, indent) : 'any'
      // Without what is in braces, only a choice or a pattern needs to be held together.
      return `${/[| ]/.test(item.replace(/\{[^]*\}/, '')) ? `(${item})` : item}[]${range(schema.minItems, schema.maxItems)}`
    }
    if (schema.type === 'object') {
      if (schema.properties) return objectOf(schema, indent)
      const key = isSchema(schema.propertyNames) ? typeOf(schema.propertyNames, indent) : 'string'
      return `{[key: ${key}]: ${typeOf(schema.additionalProperties ?? true, indent)}}`
    }
    if (schema.type === 'integer' || schema.type === 'number') return numberType(schema)
    return schema.type === 'string' ? stringType(schema) : String(schema.type ?? 'any')
  }

  function fieldsOf({ properties = {}, required = [] }: Schema, indent: string): string {
    const inner = `${indent} `
    const fields = Object.entries(properties).map(([name, node]) => {
      const target = resolved(node)
      const own = isSchema(node) ? node : {}
      const facts = isSchema(target) ? { ...target, ...own } : own
      const isOptional = !required.includes(name) || facts.default !== undefined
      const words = [
        facts.description?.replace(/\s+/g, ' ').trim(),
        facts.writeOnly ? 'Secret.' : undefined,
        typeof facts.example === 'string' && !facts.description ? `Such as ${facts.example}.` : undefined
      ].filter(Boolean)
      return {
        text: `${name}${isOptional ? '?' : ''}: ${typeOf(node, inner)}${facts.default !== undefined ? ` = ${JSON.stringify(facts.default)}` : ''}`,
        words: words.join(' ')
      }
    })
    const line = `{ ${fields.map(({ text }) => text).join(', ')} }`
    if (fields.length === 0) return '{}'
    if (line.length <= longestLine && !line.includes('\n') && fields.every(({ words }) => !words)) return line
    const lines = fields.map(({ text, words }) => {
      const said = words && ` // ${words}`
      // Beside the name, also where the type goes on below it.
      return inner + (text.includes('\n') ? text.replace('\n', `${said}\n`) : text + said)
    })
    return `{\n${lines.join('\n')}\n${indent}}`
  }

  const text = typeOf(root, '')
  return [text, ...Array.from(shared, ([name, type]) => `${name} = ${type}`)].join('\n')
}

/** The part of a schema that a path of a value leads to. Undefined where it is not known. */
export const schemaAt = (root: Node, path: readonly PropertyKey[]): Node | undefined => {
  const definitions = isSchema(root) ? ((root.$defs ?? {}) as Record<string, Node>) : {}
  const step = (node: Node, [key, ...rest]: readonly PropertyKey[]): Node | undefined => {
    if (!isSchema(node)) return undefined
    if (node.$ref)
      return step(definitions[node.$ref.split('/').at(-1) ?? ''] ?? true, key === undefined ? [] : [key, ...rest])
    if (key === undefined) return node
    for (const branch of [...(node.anyOf ?? []), ...(node.oneOf ?? [])]) {
      const found = step(branch, [key, ...rest])
      if (found) return found
    }
    if (typeof key === 'number') return isSchema(node.items) ? step(node.items, rest) : undefined
    const field = node.properties?.[String(key)]
    if (field !== undefined) return step(field, rest)
    return isSchema(node.additionalProperties) ? step(node.additionalProperties, rest) : undefined
  }
  const found = step(root, path)
  return isSchema(found) ? { ...found, $defs: definitions as Schema['$defs'] } : found
}
