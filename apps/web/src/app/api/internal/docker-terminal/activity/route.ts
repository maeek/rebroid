import { internalStatus, readInternalJson, runInternalRoute } from '@/server/http/internal-route'
import { parseTerminalActivity, recordTerminalActivity } from '@/server/orchestrator/platform/terminal-activity'

/** The orchestrator reports container terminals here, and opens a shell only after this answered that it is stored. */
export const POST = (request: Request) =>
  runInternalRoute(request, {
    input: async () => parseTerminalActivity(await readInternalJson(request)),
    handle: async activity => {
      await recordTerminalActivity(activity)
      return internalStatus(204)
    }
  })
