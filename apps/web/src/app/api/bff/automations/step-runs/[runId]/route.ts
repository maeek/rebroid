import { z } from 'zod'
import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput } from '@/server/http/route-input'
import { readStepTrialRun } from '@/server/orchestrator/automations/workflow-trace-query'
import { runSelectorPattern } from '@/shared/model/input-limits'

const selector = z.string().regex(runSelectorPattern)

export const GET = (request: Request, context: { params: Promise<{ runId: string }> }) =>
  runRouteHandler(
    async () => {
      const runId = parseRouteInput(selector, (await context.params).runId, 'Invalid step run request.')
      return readStepTrialRun(runId, request.signal)
    },
    { headers: { 'cache-control': 'private, no-store' } }
  )
