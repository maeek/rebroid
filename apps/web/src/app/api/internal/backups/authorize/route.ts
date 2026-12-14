import { authorizeBackupTransfer, parseBackupTransferRequest } from '@/server/backups/transfer-authorization'
import { internalRouteHeaders, internalStatus, runInternalRoute } from '@/server/http/internal-route'

/** The orchestrator asks here before a browser downloads or uploads a backup through the edge. */
export const GET = (request: Request) =>
  runInternalRoute(request, {
    input: () => parseBackupTransferRequest(new URL(request.url).searchParams),
    handle: async transfer => {
      const identity = await authorizeBackupTransfer(transfer)
      if (!identity) return internalStatus(403)
      return Response.json(identity, { headers: internalRouteHeaders })
    }
  })
