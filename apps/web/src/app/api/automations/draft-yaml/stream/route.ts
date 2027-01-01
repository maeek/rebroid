import { machineTypeTargets, workflowMachineTypes } from '@rebroid/core/automation/machine-types'
import { workflowTargetKinds } from '@rebroid/core/automation/target-capabilities'
import {
  AUTOMATION_DRAFT_PROMPT_MAX_LENGTH,
  AUTOMATION_DRAFT_WORKFLOW_MAX_LENGTH
} from '@rebroid/core/automation/yaml-draft'
import { NextRequest } from 'next/server'
import { z } from 'zod'
import { runResponseRouteHandler } from '@/server/http/route-handler'
import { parseBoundedRouteJson } from '@/server/http/route-input'
import { assertAutomationPermission, listCommandsFor } from '@/server/orchestrator/automations/action-helpers'
import { assertMayUseKind } from '@/server/orchestrator/automations/target-permissions'
import { openWorkflowDraft } from '@/server/orchestrator/automations/workflow-draft'
import { listManagementCommands } from '@/server/orchestrator/automations/workflow-steps'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { mayUseTargetKind } from '@/shared/permissions/workflows'

export const dynamic = 'force-dynamic'

const modelSelection = z.string().max(200).optional()
const draftInput = z.object({
  prompt: z.string().trim().min(1).max(AUTOMATION_DRAFT_PROMPT_MAX_LENGTH),
  // Null lets the model decide whether the workflow needs a machine, and of which type.
  machineType: z.enum(workflowMachineTypes).nullable().default('android'),
  currentYaml: z.string().max(AUTOMATION_DRAFT_WORKFLOW_MAX_LENGTH).optional(),
  providerId: modelSelection,
  modelId: modelSelection,
  visionProviderId: modelSelection,
  visionModelId: modelSelection,
  clarifications: z
    .array(z.object({ question: z.string().min(1).max(500), answer: z.string().min(1).max(1000) }))
    .max(5)
    .optional()
})

export const POST = (request: NextRequest) =>
  runResponseRouteHandler(async () => {
    const user = await getCurrentUserContext('api')
    assertAutomationPermission(user, 'automations:manage')
    assertAutomationPermission(user, 'automations:run-ai')
    const input = await parseBoundedRouteJson(request, draftInput, {
      maxBytes: 128 * 1024,
      tooLargeMessage: 'The workflow draft request is too large.',
      invalidMessage: `Enter a prompt of up to ${AUTOMATION_DRAFT_PROMPT_MAX_LENGTH} characters and valid settings.`
    })
    const kind = input.machineType && machineTypeTargets[input.machineType]
    if (kind) assertMayUseKind(user, kind)
    const kinds = kind ? [kind] : workflowTargetKinds.filter(each => mayUseTargetKind(user, each))
    const [features, ...commandsOfKinds] = await Promise.all([
      loadFeatureFlags(),
      ...kinds.map(each => listCommandsFor(user, each))
    ])
    const body = await openWorkflowDraft(
      user.ownerUserId,
      {
        ...input,
        allowedTools: [...new Set(commandsOfKinds.flat().map(command => command.uses))],
        managementSteps: listManagementCommands(user, features)
          .filter(({ unavailable }) => !unavailable)
          .map(({ uses, description, inputSchema }) => ({ uses, description, inputSchema }))
      },
      request.signal
    )
    return new Response(body, {
      headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' }
    })
  })
