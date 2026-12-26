import { NextRequest } from 'next/server'
import { rejectCrossOriginRequest } from '@/server/http/csrf'
import { runRouteHandler } from '@/server/http/route-handler'
import { uploadConnectionFile, type ConnectionSessionParams } from '@/server/orchestrator/virtual-machines/connections'

export const runtime = 'nodejs'

/** Outside the proxy, which would keep a copy of the body, so it checks the origin itself. */
export const POST = (request: NextRequest, context: { params: Promise<ConnectionSessionParams> }) =>
  rejectCrossOriginRequest(request) ?? runRouteHandler(async () => uploadConnectionFile(await context.params, request))
