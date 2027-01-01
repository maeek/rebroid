import type { ManagementStep } from './management-steps'
import type { AutomationCommandOutputMetadata } from '@rebroid/core/automation/definition'

/**
 * Writes the actions as the file of core that the orchestrator and the editor know them from. A spec compares it, so
 * that nobody has to write an action twice.
 */

type Output = AutomationCommandOutputMetadata

const literal = (value: unknown) => JSON.stringify(value)

const outputText = ({ key, label, type, description, example, kind, item }: Output): string => {
  const more = {
    ...(example !== undefined && { example: literal(example) }),
    ...(kind && { kind: literal(kind) }),
    ...(item && { item: typeof item === 'string' ? literal(item) : `[${item.map(outputText).join(', ')}]` })
  }
  const facts = Object.entries(more).map(([name, text]) => `${name}: ${text}`)
  const args = [key, label, type].map(literal)
  if (description || facts.length > 0) args.push(literal(description))
  if (facts.length > 0) args.push(`{ ${facts.join(', ')} }`)
  return `output(${args.join(', ')})`
}

const constantName = (uses: string) =>
  `${uses
    .split('.')
    .slice(1)
    .map((part, at) => (at === 0 ? part : part.charAt(0).toUpperCase() + part.slice(1)))
    .join('')}Outputs`

const header = `// Written by a spec of web: apps/web/src/server/public-api/steps/management-steps.spec.ts. Do not edit it.
// After a change to the public API, run that spec and add \`-u\` at the end.
import type { AutomationCommandOutputMetadata } from "../definition";
import type { ManagementAction } from "./action";

const output = (
  key: string,
  label: string,
  type: AutomationCommandOutputMetadata["type"],
  description = "",
  more: Pick<AutomationCommandOutputMetadata, "example" | "kind" | "item"> = {},
): AutomationCommandOutputMetadata => ({
  key,
  label,
  type,
  description,
  ...more,
});
`

export const actionsFile = (steps: readonly ManagementStep[]) => {
  const lists = Map.groupBy(steps, ({ facts }) => facts.outputs.map(outputText).join(',\n'))
  const names = new Map<string, string>()
  const constants = [...lists].flatMap(([text, [{ facts }, ...others]]) => {
    if (others.length === 0 || facts.outputs.length < 2) return []
    names.set(text, constantName(facts.uses))
    return [`const ${constantName(facts.uses)} = [${text}];`]
  })
  const actions = steps.map(({ facts: { outputs, ...facts } }) => {
    const text = outputs.map(outputText).join(',\n')
    const own = Object.entries(facts).map(([name, value]) => `${name}: ${literal(value)}`)
    return `${literal(facts.uses)}: { ${[...own, `outputs: ${names.get(text) ?? `[${text}]`}`].join(', ')} }`
  })
  return [
    header,
    ...constants,
    '/** The actions of the public API that are steps of a workflow, by their name there. */',
    `export const managementActions: Readonly<Record<string, ManagementAction>> = { ${actions.join(',\n')} };`,
    ''
  ].join('\n')
}
