import { machineTypeTargets, workflowMachineTypes } from '@rebroid/core/automation/machine-types'
import { AUTOMATION_DRAFT_PROMPT_MAX_LENGTH } from '@rebroid/core/automation/yaml-draft'
import { NextRequest } from 'next/server'
import { z } from 'zod'
import { runResponseRouteHandler } from '@/server/http/route-handler'
import { parseBoundedRouteJson } from '@/server/http/route-input'
import { assertAutomationPermission, listCommandsFor } from '@/server/orchestrator/automations/action-helpers'
import { assertMayUseKind } from '@/server/orchestrator/automations/target-permissions'
import { openWorkflowDraft } from '@/server/orchestrator/automations/workflow-draft'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'

export const dynamic = 'force-dynamic'

const modelSelection = z.string().max(200).optional()
const draftInput = z.object({
  prompt: z.string().trim().min(1).max(AUTOMATION_DRAFT_PROMPT_MAX_LENGTH),
  machineType: z.enum(workflowMachineTypes).default('android'),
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
    const kind = machineTypeTargets[input.machineType]
    assertMayUseKind(user, kind)
    const commands = await listCommandsFor(user, kind)
    const body = await openWorkflowDraft(
      user.ownerUserId,
      { ...input, allowedTools: commands.map(command => command.uses) },
      request.signal
    )
    return new Response(body, {
      headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' }
    })
  })
