import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput } from '@/server/http/route-input'
import { readShortcutOptions } from '@/server/shortcuts/queries'
import { shortcutScope } from '@/shared/contracts/workflow-shortcut'

export const GET = (request: Request) =>
  runRouteHandler(() =>
    readShortcutOptions(parseRouteInput(shortcutScope, new URL(request.url).searchParams.get('scope') ?? 'all'))
  )
