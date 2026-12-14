import { runRouteHandler } from '@/server/http/route-handler'
import { readAiProviderBillingIssues } from '@/server/orchestrator/settings/ai-provider-billing-query'

export const GET = (request: Request) =>
  runRouteHandler(() => readAiProviderBillingIssues(request.signal), { headers: { 'cache-control': 'no-store' } })
