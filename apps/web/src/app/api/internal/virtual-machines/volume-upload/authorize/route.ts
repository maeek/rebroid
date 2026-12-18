import { internalRouteHeaders, internalStatus, runInternalRoute } from '@/server/http/internal-route'
import { authorizeVolumeUpload } from '@/server/orchestrator/virtual-machines/volume-upload-transfer'

/** The orchestrator asks here before a browser uploads a volume image through the edge. */
export const GET = (request: Request) =>
  runInternalRoute(request, {
    handle: async () => {
      const identity = await authorizeVolumeUpload()
      if (!identity) return internalStatus(403)
      return Response.json(identity, { headers: internalRouteHeaders })
    }
  })
