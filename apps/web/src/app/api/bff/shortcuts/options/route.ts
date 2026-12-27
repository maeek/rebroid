import { z } from 'zod'
import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput } from '@/server/http/route-input'
import { readWorkflowRunTargets } from '@/server/orchestrator/automations/run-targets'
import { readMachineShortcutOptions, readShortcutOptions } from '@/server/shortcuts/queries'
import { shortcutScope } from '@/server/shortcuts/schemas'

export const GET = (request: Request) =>
  runRouteHandler(async () => {
    const params = new URL(request.url).searchParams
    const scope = parseRouteInput(shortcutScope, params.get('scope') ?? 'all')
    const kind = parseRouteInput(z.enum(['machine', 'workflow']), params.get('kind') ?? 'workflow')
    if (kind === 'machine') return readMachineShortcutOptions(scope)
    // The form also has other workflows to show, so it does not wait long for a silent engine.
    return scope === 'all' ? readWorkflowRunTargets({ patient: false }) : readShortcutOptions(scope)
  })
