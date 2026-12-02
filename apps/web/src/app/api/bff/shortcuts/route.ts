import { z } from 'zod'
import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput } from '@/server/http/route-input'
import { readShortcuts } from '@/server/shortcuts/queries'
import { shortcutScope } from '@/shared/contracts/workflow-shortcut'

export const GET = (request: Request) =>
  runRouteHandler(() => {
    const params = new URL(request.url).searchParams
    const scope = parseRouteInput(shortcutScope, params.get('scope') ?? 'all')
    const limit = parseRouteInput(z.coerce.number().int().min(1).max(100).optional(), params.get('limit') ?? undefined)
    return readShortcuts(scope, limit)
  })
