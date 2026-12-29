import { internalStatus, readInternalJson, runInternalRoute } from '@/server/http/internal-route'
import { parseContainerActivity, recordContainerActivity } from '@/server/orchestrator/platform/container-activity'

/** The orchestrator reports here what workflows and automatic updates did to Docker containers. */
export const POST = (request: Request) =>
  runInternalRoute(request, {
    input: async () => parseContainerActivity(await readInternalJson(request)),
    handle: activity => {
      recordContainerActivity(activity)
      return internalStatus(204)
    }
  })
