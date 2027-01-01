import { managedKindTargets, type ManagedKind } from '@rebroid/core/automation/management/action'
import { isRecord, propertiesOf, type Values } from './management-schema'
import { isThisMachine } from './workflow-objects'
import type { WorkflowCommand } from '@/shared/contracts/workflow-steps'

/**
 * Some steps exist twice: on the machine of the workflow, and on a machine that the step names. People see one step
 * with a machine, and which of the two it is follows from the machine.
 */

/** The field in which a step names the machine that it acts on. */
export const machineFieldOf = ({ management }: WorkflowCommand): { key: string; kind: ManagedKind } | undefined => {
  for (const [key, field] of Object.entries(management?.fields ?? {}))
    if (field.type === 'resource' && !field.many && managedKindTargets[field.kind]) return { key, kind: field.kind }
  return undefined
}

/** The steps that do the same as this one on a machine that they name. */
export const namedTwinsOf = (uses: string, commands: readonly WorkflowCommand[]) =>
  commands.filter(command => command.management?.twin === uses && machineFieldOf(command))

const idOf = (value: unknown) => (isRecord(value) && typeof value.id === 'string' ? value.id : undefined)

/** A step on the workflow's own machine names an object by its ID or its name, and a management step by a ref. */
const toNative = (input: Values, native: WorkflowCommand) =>
  Object.fromEntries(
    Object.keys(propertiesOf(native.inputSchema)).flatMap(key => {
      const source = input[key] ?? input[key.replace(/Id$/, '')]
      const value = idOf(source) ?? source
      return value === undefined ? [] : [[key, value] as const]
    })
  )

const toNamed = (input: Values, named: WorkflowCommand) =>
  Object.fromEntries(
    Object.entries(named.management?.fields ?? {}).flatMap(([key, field]) => {
      const source = input[key] ?? input[`${key}Id`]
      if (source === undefined || source === '') return []
      const isObject = field.type === 'resource'
      return [[key, isObject && typeof source === 'string' ? { id: source } : source] as const]
    })
  )

/** The same step for another machine, with the values that both have. */
export const namedInput = (input: Values, named: WorkflowCommand, machine: unknown): Record<string, unknown> => ({
  ...toNamed(input, named),
  [machineFieldOf(named)?.key ?? 'machine']: machine
})

/** The step on the workflow's own machine, when this one names just that. Null otherwise. */
export const nativeInput = (
  input: Values,
  named: WorkflowCommand,
  native: WorkflowCommand | undefined
): Record<string, unknown> | null => {
  const field = machineFieldOf(named)
  if (!native || !field || !isThisMachine(input[field.key])) return null
  return { ...native.editor.inputDefaults, ...toNative(input, native) }
}
