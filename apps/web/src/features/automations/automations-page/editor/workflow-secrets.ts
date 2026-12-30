import type { WorkflowInputDeclaration } from '@rebroid/core/automation/definition'

/** What a save does to the secrets of a workflow: the ones it would delete, and the values it sets. */
export const secretsOnSave = (
  configured: readonly string[],
  declarations: readonly WorkflowInputDeclaration[],
  changes: Readonly<Record<string, string | null>>
) => {
  const declared = declarations.filter(({ type }) => type === 'secret').map(({ key }) => key)
  return {
    removed: configured.filter(key => !declared.includes(key)),
    changed: Object.fromEntries(
      declared.filter(key => Object.hasOwn(changes, key)).map(key => [key, changes[key]] as const)
    )
  }
}
