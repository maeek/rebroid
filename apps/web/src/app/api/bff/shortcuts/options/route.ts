import { z } from 'zod'
import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput } from '@/server/http/route-input'
import { readShortcutOptions, readDeviceShortcutOptions } from '@/server/shortcuts/queries'
import { shortcutScope } from '@/shared/contracts/workflow-shortcut'

export const GET = (request: Request) =>
  runRouteHandler(async () => {
    const params = new URL(request.url).searchParams
    const scope = parseRouteInput(shortcutScope, params.get('scope') ?? 'all')
    const kind = parseRouteInput(z.enum(['device', 'workflow']), params.get('kind') ?? 'workflow')
    return kind === 'device' ? readDeviceShortcutOptions(scope) : readShortcutOptions(scope)
  })
