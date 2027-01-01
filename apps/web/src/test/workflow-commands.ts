import { managementSteps, type ManagementStep } from '@/server/public-api/steps/management-steps'
import type { WorkflowCommand } from '@/shared/contracts/workflow-steps'

/** What a step on a machine is without anything special about it. */
export const nativeCommand = (uses: string, more: Partial<WorkflowCommand> = {}): WorkflowCommand => ({
  uses,
  label: uses,
  description: '',
  requiredPermissions: [],
  administratorOnly: false,
  needs: [],
  inputSchema: {},
  outputs: [],
  editor: { inputDefaults: {}, inputFieldOrder: [], yamlSnippetFields: [] },
  ...more
})

const commandOf = ({ action, facts, fields, schema }: ManagementStep): WorkflowCommand =>
  nativeCommand(facts.uses, {
    label: action.op.summary,
    description: action.op.description ?? action.op.summary,
    ...(facts.losesData && { losesData: true }),
    inputSchema: schema,
    outputs: [...facts.outputs],
    editor: {
      inputDefaults: {},
      inputFieldOrder: fields.map(({ name }) => name),
      yamlSnippetFields: []
    },
    management: facts
  })

/** The real management steps as the editor gets them, for somebody who can use each. */
export const managementCommands: readonly WorkflowCommand[] = [...managementSteps.values()].map(commandOf)

export const managementCommand = (uses: string) => {
  const command = managementCommands.find(item => item.uses === uses)
  if (!command) throw new Error(`There is no step ${uses}.`)
  return command
}
