import { visitAutomationSteps } from '@rebroid/core/automation/definition'
import { stepOn } from '@rebroid/core/automation/step-on'
import 'server-only'
import { z } from 'zod'
import {
  assertAutomationPermission,
  listPermittedAutomationCommands,
  validatePermittedWorkflowYaml
} from '@/server/orchestrator/automations/action-helpers'
import { saveAutomationAction } from '@/server/orchestrator/automations/automation-management-actions'
import { orchestratorAutomationsClient as client } from '@/server/orchestrator/automations/client'
import { auditedTarget } from '@/server/orchestrator/automations/target-audit'
import { targetKindOf } from '@/server/orchestrator/automations/target-permissions'
import { actionData } from '@/server/public-api/operation'
import { startSavedWorkflow, workflowInputs } from '@/server/public-api/start-run'
import { machineField } from './machines'
import { answerWhenEnded } from './runs'
import { defineTool, failure, json } from './tool'

export const listWorkflows = defineTool({
  name: 'list_workflows',
  title: 'List workflows',
  description:
    'Lists the saved workflows with the type of machine and the inputs they take. Name one in `workflowId` to read its YAML, also as an example for save_workflow.',
  scope: 'workflows:read',
  rule: 'workflow.read',
  input: z.strictObject({ workflowId: z.uuid().optional() }),
  hints: { readOnly: true },
  audit: ({ workflowId }) => ({ workflowId }),
  run: async ({ workflowId }, { actor }) => {
    assertAutomationPermission(actor, 'automations:run')
    if (!workflowId) return json(await client.listRunnableOptions(actor.ownerUserId))
    assertAutomationPermission(actor, 'automations:manage')
    const { id, name, yaml, inputRevision } = await client.get(actor.ownerUserId, workflowId)
    return json({ id, name, inputRevision, yaml })
  }
})

export const runWorkflow = defineTool({
  name: 'run_workflow',
  title: 'Run a workflow',
  description:
    'Runs a saved workflow on a machine and waits up to 25 seconds for its end. A workflow can have steps that lose data. Send the same `key` again when you got no answer: the workflow then runs only once.',
  scope: 'runs:start',
  rule: 'workflow.run',
  input: z.strictObject({
    workflowId: z.uuid(),
    target: machineField,
    startIfNeeded: z.boolean().optional().describe('Starts an Android device of Rebroid that is off.'),
    profileName: z
      .string()
      .min(1)
      .max(64)
      .optional()
      .describe('A saved profile of an Android device. Without it, the one in use.'),
    inputs: workflowInputs.describe('Values for the inputs of the workflow.'),
    inputRevision: z.int().nonnegative().optional().describe('From list_workflows, needed with `inputs`.'),
    key: z
      .string()
      .regex(/^[!-~]{1,128}$/)
      .describe('A new random text for each run you want.')
  }),
  hints: { readOnly: false, destructive: true, idempotent: true },
  audit: ({ workflowId, target }) => ({ workflowId, ...auditedTarget(target) }),
  run: async ({ workflowId, target, startIfNeeded, profileName, inputs, inputRevision, key }, call) => {
    const { id } = await startSavedWorkflow(
      call.actor,
      workflowId,
      {
        target,
        inputs,
        inputRevision,
        ...(startIfNeeded && { startPolicy: 'start-if-needed' as const }),
        ...(profileName && { profileMode: 'persistent' as const, profileName })
      },
      { key, credential: call.credential },
      'assistant'
    )
    return answerWhenEnded(id, call)
  }
})

export const saveWorkflow = defineTool({
  name: 'save_workflow',
  title: 'Save a workflow',
  description:
    'Checks workflow YAML and saves it, so that it can run again without you. Read a saved workflow with list_workflows for the format. With `workflowId` it replaces that workflow.',
  scope: 'workflows:write',
  rule: 'workflow.write',
  input: z.strictObject({
    yaml: z.string().min(1).max(250_000),
    workflowId: z.uuid().optional().describe('The workflow to replace. Leave it out for a new one.')
  }),
  hints: { readOnly: false, destructive: true },
  audit: ({ workflowId }) => ({ workflowId }),
  run: async ({ yaml, workflowId }, { actor }) => {
    assertAutomationPermission(actor, 'automations:manage')
    const { valid, errors, definition } = await validatePermittedWorkflowYaml(actor, yaml)
    if (!valid || !definition) return failure(['The workflow was not saved.', ...errors].join('\n'))
    const kind = targetKindOf(definition)
    const losing = new Set(
      (await listPermittedAutomationCommands(actor))
        .filter(command => stepOn(command, kind).losesData)
        .map(({ uses }) => uses)
    )
    const stepsThatLoseData = new Set<string>()
    visitAutomationSteps(definition.spec.steps, step => {
      if ('uses' in step && losing.has(step.uses)) stepsThatLoseData.add(step.uses)
    })
    const { id, name } = await actionData(saveAutomationAction({ id: workflowId ?? null, yaml }))
    return json({ id, name, ...(stepsThatLoseData.size > 0 && { stepsThatLoseData: [...stepsThatLoseData] }) })
  }
})
