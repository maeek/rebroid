import { offersAll, workflowTargetKinds } from '@rebroid/core/automation/target-capabilities'
import { workflowRunOutputs, workflowRunUses } from '@rebroid/core/automation/workflow-run-step'
import 'server-only'
import { unavailableFor, type Features } from '@/server/public-api/action-access'
import { managementSteps, type ManagementStep } from '@/server/public-api/steps/management-steps'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { hasPermission } from '@/shared/permissions/permissions'
import { mayUseTargetKind } from '@/shared/permissions/workflows'
import { loadFeatureFlags } from '../features'
import { canUseAutomationCommand, type CurrentAutomationUser } from './action-helpers'
import { assistantMay } from './assistant-rules'
import { orchestratorAutomationsClient } from './client'
import { missingPermissions } from './target-permissions'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type { StepUnavailable, WorkflowCommand } from '@/shared/contracts/workflow-steps'

const permissionMissing = (detail: string): StepUnavailable => ({ reason: 'permission', detail })
const administratorsOnly: StepUnavailable = { reason: 'administrator', detail: '' }

/** Why no machine lets the account use a command. */
const whyNotOnMachines = (
  user: CurrentAutomationUser,
  command: AutomationCommand,
  features: Features
): StepUnavailable | undefined => {
  if (command.feature && !isFeatureEffective(features, command.feature))
    return { reason: 'feature', detail: command.feature }
  if (canUseAutomationCommand(user, command)) return undefined
  const kinds = workflowTargetKinds.filter(kind => offersAll(kind, command.needs) && mayUseTargetKind(user, kind))
  const missing = kinds.map(kind => missingPermissions(user, kind, command)).find(permissions => permissions.length > 0)
  return missing && !command.administratorOnly ? permissionMissing(missing[0]) : administratorsOnly
}

const workflowRunCommand = (user: CurrentAutomationUser): WorkflowCommand => ({
  uses: workflowRunUses,
  label: 'Run another workflow',
  description: 'Runs another workflow of the same account and waits for it. It fails when that workflow fails.',
  requiredPermissions: ['automations:run'],
  administratorOnly: false,
  needs: [],
  inputSchema: {
    type: 'object',
    properties: {
      workflow: { type: 'object', description: 'The workflow to run.' },
      machine: { type: 'object', description: 'What it runs on. Left out for a workflow without a machine.' },
      inputs: {
        type: 'object',
        additionalProperties: { type: 'string' },
        description: 'Values for the inputs of the other workflow, by their key.'
      }
    },
    required: ['workflow'],
    additionalProperties: false
  },
  outputs: [...workflowRunOutputs],
  editor: { inputDefaults: {}, inputFieldOrder: ['workflow', 'machine', 'inputs'], yamlSnippetFields: ['workflow'] },
  ...withReason(
    (!hasPermission(user.permissions, 'automations:run') && permissionMissing('automations:run')) ||
      (!assistantMay(user, 'workflow.run') && { reason: 'limit', detail: 'workflow.run' }) ||
      undefined
  )
})

const withReason = (unavailable: StepUnavailable | undefined) => (unavailable ? { unavailable } : {})

/** A step that manages something in Rebroid, as the editor and an assistant that writes a workflow see it. */
const managementCommand = (
  { action, facts, fields, schema, onlyInRun }: ManagementStep,
  whyUnavailable: ReturnType<typeof unavailableFor>
): WorkflowCommand => {
  const { summary, description = summary } = action.op
  return {
    uses: facts.uses,
    label: summary,
    description,
    requiredPermissions: [],
    administratorOnly: Boolean(action.administrator),
    ...(facts.losesData && { losesData: true as const }),
    needs: [],
    inputSchema: schema,
    outputs: [...facts.outputs],
    editor: {
      inputDefaults: {},
      inputFieldOrder: fields.map(({ name }) => name),
      yamlSnippetFields: fields.filter(field => field.facts.required).map(({ name }) => name)
    },
    management: facts,
    ...(onlyInRun && { onlyInRun: true as const }),
    ...withReason(whyUnavailable(action))
  }
}

/** The steps that need no machine because they manage something in Rebroid, or run another workflow. */
export const listManagementCommands = (user: CurrentAutomationUser, features: Features): WorkflowCommand[] => {
  const whyUnavailable = unavailableFor(user, features)
  return [
    workflowRunCommand(user),
    ...[...managementSteps.values()].map(step => managementCommand(step, whyUnavailable))
  ]
}

/**
 * Every step that a workflow can have, with the reason why the account cannot use it, so that the editor finds a step
 * also for somebody who lacks a right. It is for writing workflows, and never for what an assistant does on a machine.
 */
export const listWorkflowCommands = async (user: CurrentAutomationUser): Promise<WorkflowCommand[]> => {
  const [commands, features] = await Promise.all([orchestratorAutomationsClient.listCommands(), loadFeatureFlags()])
  return [
    ...commands.map(command => ({ ...command, ...withReason(whyNotOnMachines(user, command, features)) })),
    ...listManagementCommands(user, features)
  ]
}
