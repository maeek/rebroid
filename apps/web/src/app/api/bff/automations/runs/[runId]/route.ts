import { z } from 'zod'
import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput } from '@/server/http/route-input'
import { readExternalWorkflowRun, readWorkflowTraceRun } from '@/server/orchestrator/automations/workflow-trace-query'
import { runSelectorPattern } from '@/shared/model/input-limits'

const selector = z.string().regex(runSelectorPattern)

const runRequest = z.object({ runId: selector, workflowId: selector, attachment: z.uuid().nullable() })

export const GET = (request: Request, context: { params: Promise<{ runId: string }> }) =>
  runRouteHandler(
    async () => {
      const params = new URL(request.url).searchParams
      const { runId, workflowId, attachment } = parseRouteInput(
        runRequest,
        {
          runId: (await context.params).runId,
          workflowId: params.get('workflow'),
          attachment: params.get('attachment')
        },
        'Invalid workflow run request.'
      )
      return attachment
        ? readExternalWorkflowRun(workflowId, runId, attachment, request.signal)
        : readWorkflowTraceRun(workflowId, runId, request.signal)
    },
    { headers: { 'cache-control': 'private, no-store' } }
  )
