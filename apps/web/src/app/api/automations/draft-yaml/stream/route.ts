import { AUTOMATION_DRAFT_PROMPT_MAX_LENGTH } from '@rebroid/automation-core/yaml-draft'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { toActionError } from '@/server/actions/safe-action'
import { parseBoundedRouteJson } from '@/server/http/route-input'
import { getRequestId } from '@/server/observability/request-id'
import {
  assertAutomationPermission,
  listPermittedDraftCommands
} from '@/server/orchestrator/automations/action-helpers'
import { openWorkflowDraft } from '@/server/orchestrator/automations/workflow-draft'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'

export const dynamic = 'force-dynamic'

const modelSelection = z.string().max(200).optional()
const draftInput = z.object({
  prompt: z.string().trim().min(1).max(AUTOMATION_DRAFT_PROMPT_MAX_LENGTH),
  providerId: modelSelection,
  modelId: modelSelection,
  visionProviderId: modelSelection,
  visionModelId: modelSelection,
  clarifications: z
    .array(z.object({ question: z.string().min(1).max(500), answer: z.string().min(1).max(1000) }))
    .max(5)
    .optional()
})

export const POST = async (request: NextRequest) => {
  try {
    const user = await getCurrentUserContext('api')
    assertAutomationPermission(user, 'automations:manage')
    assertAutomationPermission(user, 'automations:run-ai')
    const input = await parseBoundedRouteJson(request, draftInput, {
      maxBytes: 128 * 1024,
      tooLargeMessage: 'The workflow draft request is too large.',
      invalidMessage: `Enter a prompt of up to ${AUTOMATION_DRAFT_PROMPT_MAX_LENGTH} characters and valid settings.`
    })
    const body = await openWorkflowDraft(
      user.ownerUserId,
      { ...input, allowedTools: await listPermittedDraftCommands(user) },
      request.signal
    )
    return new Response(body, {
      headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' }
    })
  } catch (error) {
    const publicError = toActionError(error, await getRequestId())
    return NextResponse.json({ message: publicError.message }, { status: publicError.status ?? 500 })
  }
}
