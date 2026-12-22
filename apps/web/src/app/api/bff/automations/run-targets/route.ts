import { runRouteHandler } from '@/server/http/route-handler'
import { readWorkflowRunTargets } from '@/server/orchestrator/automations/run-targets'

export const GET = () => runRouteHandler(readWorkflowRunTargets)
