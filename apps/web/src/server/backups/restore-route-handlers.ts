import 'server-only'
import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput, readRouteJson } from '@/server/http/route-input'
import {
  getRestorePreflight,
  requestRestore,
  requestRestoreInput,
  restorePreflightIdInput,
  startRestorePreflight,
  startRestorePreflightInput
} from './restore-service'
import type { RestoreEntryPoint } from '@/shared/contracts/backups'

type PreflightContext = { params: Promise<{ preflightId: string }> }

/** The BFF routes of one restore entry point; the console and the setup screen differ only in who may call them. */
export const restoreRouteHandlers = (entryPoint: RestoreEntryPoint) => ({
  startPreflight: (request: Request) =>
    runRouteHandler(
      async () =>
        startRestorePreflight(
          entryPoint,
          parseRouteInput(
            startRestorePreflightInput,
            await readRouteJson(request),
            'Choose a backup, and enter its passphrase if it has one.'
          )
        ),
      { fallbackMessage: 'Could not check the backup.' }
    ),

  getPreflight: (_request: Request, context: PreflightContext) =>
    runRouteHandler(async () =>
      getRestorePreflight(entryPoint, parseRouteInput(restorePreflightIdInput, (await context.params).preflightId))
    ),

  request: (request: Request) =>
    runRouteHandler(
      async () =>
        requestRestore(
          entryPoint,
          parseRouteInput(
            requestRestoreInput,
            await readRouteJson(request),
            'Check the restore confirmation and try again.'
          )
        ),
      { fallbackMessage: 'Could not start the restore.' }
    )
})
