import { visitAutomationSteps } from '@rebroid/core/automation/definition'
import { stepOn } from '@rebroid/core/automation/step-on'
import { workflowInputValueField } from '@rebroid/core/contracts/automations'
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
import { startSavedWorkflow } from '@/server/public-api/start-run'
import { machineField, usableMachine } from './machines'
import { readAnswer } from './read-answer'
import { linesOf } from './render'
import { hasEnded, runAnswer } from './run-answer'
import { endOfRun, pictureOf } from './runs'
import { countField, defineTool, failure, idField, keyField, recordField, text, textField } from './tool'
import type { RunnableAutomationOption } from '@rebroid/core/contracts/automations'

/** What a workflow needs to be started, in one line. */
const workflowItem = ({
  id,
  name,
  machineInputs,
  resourceInputs,
  inputs,
  inputRevision,
  configuredSecrets
}: RunnableAutomationOption) => ({
  name,
  id,
  machine: machineInputs.map(({ type }) => type),
  // A secret with a saved value is not asked for.
  inputs: inputs?.map(({ key, type, required, default: saved }) =>
    [
      key,
      type === 'secret' && ' secret',
      !(required && saved === undefined && !configuredSecrets?.includes(key)) && ' optional'
    ]
      .filter(Boolean)
      .join('')
  ),
  inputRevision: inputs?.length ? inputRevision : undefined,
  resourceInputs
})

export const listWorkflows = defineTool({
  name: 'list_workflows',
  title: 'List workflows',
  description:
    'The saved workflows, with the type of machine and the inputs they take. With `workflowId`, the YAML of one, also as an example for save_workflow.',
  scope: 'workflows:read',
  rule: 'workflow.read',
  input: z.strictObject({
    workflowId: idField.optional(),
    search: textField().optional(),
    after: countField.optional()
  }),
  hints: { readOnly: true },
  audit: ({ workflowId }) => ({ workflowId }),
  run: async ({ workflowId, search, after }, { actor }) => {
    assertAutomationPermission(actor, 'automations:run')
    if (!workflowId) {
      const workflows = await client.listRunnableOptions(actor.ownerUserId)
      return text(readAnswer(workflows.map(workflowItem), { detail: 'full', search, after }))
    }
    assertAutomationPermission(actor, 'automations:manage')
    const { yaml } = await client.get(actor.ownerUserId, workflowId)
    return text(
      linesOf(yaml.trimEnd())
        .map(line => ` ${line}`)
        .join('\n')
    )
  }
})

export const runWorkflow = defineTool({
  name: 'run_workflow',
  title: 'Run a workflow',
  description:
    'Runs a saved workflow on a machine and waits up to 25 seconds for its end. A workflow can have steps that lose data.',
  scope: 'runs:start',
  rule: 'workflow.run',
  input: z.strictObject({
    workflowId: idField,
    machine: machineField,
    startIfNeeded: z.boolean().optional().describe('Starts an Android device of Rebroid that is off.'),
    profileName: textField(64).optional().describe('A saved profile of an Android device. Without it, the one in use.'),
    inputs: recordField(workflowInputValueField).optional(),
    inputRevision: countField.optional().describe('From list_workflows, needed with `inputs`.'),
    key: keyField
  }),
  hints: { readOnly: false, destructive: true, idempotent: true },
  audit: ({ workflowId }) => ({ workflowId }),
  run: async ({ workflowId, machine, startIfNeeded, profileName, inputs, inputRevision, key }, call) => {
    const target = await usableMachine(call.actor, machine)
    call.about(auditedTarget(target))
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
    const ended = await endOfRun(id, call)
    return runAnswer(ended, hasEnded(ended) ? await pictureOf(call, id) : null)
  }
})

export const saveWorkflow = defineTool({
  name: 'save_workflow',
  title: 'Save a workflow',
  description:
    'Checks workflow YAML and saves it, so that it can run again without you. Read one with list_workflows for the format.',
  scope: 'workflows:write',
  rule: 'workflow.write',
  input: z.strictObject({
    yaml: textField(250_000),
    workflowId: idField.optional().describe('Replaces this workflow.')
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
    return text(readAnswer({ saved: name, id, stepsThatLoseData: [...stepsThatLoseData] }, { detail: 'short' }))
  }
})
