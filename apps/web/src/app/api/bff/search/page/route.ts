import { z } from 'zod'
import { runRouteHandler } from '@/server/http/route-handler'
import { parseBoundedRouteJson } from '@/server/http/route-input'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { searchWorkspacePage } from '@/server/search/page-search'
import type { WorkspacePageSearchQuery } from '@/shared/contracts/workspace-search'

const input = z.strictObject({
  pathname: z.string().max(256),
  params: z.string().max(8192),
  q: z.string().trim().max(200)
}) satisfies z.ZodType<WorkspacePageSearchQuery>

export const POST = (request: Request) =>
  runRouteHandler(async () => {
    const user = await getCurrentUserContext('api')
    const query = await parseBoundedRouteJson(request, input, {
      maxBytes: 16 * 1024,
      invalidMessage: 'Invalid page search.',
      tooLargeMessage: 'Page search is too large.'
    })
    return searchWorkspacePage(user, query)
  })
