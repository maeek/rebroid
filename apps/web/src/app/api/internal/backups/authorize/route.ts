import { hasInternalSecret } from '@/server/auth/internal-secret'
import { authorizeBackupTransfer, parseBackupTransferRequest } from '@/server/backups/transfer-authorization'

/** The orchestrator asks here before a browser downloads or uploads a backup through the edge. */
export const GET = async (request: Request) => {
  const headers = { 'Cache-Control': 'no-store' }
  if (!hasInternalSecret(request.headers)) return new Response(null, { status: 401, headers })

  const transfer = parseBackupTransferRequest(new URL(request.url).searchParams)
  if (!transfer) return new Response(null, { status: 400, headers })

  const identity = await authorizeBackupTransfer(transfer)
  if (!identity) return new Response(null, { status: 403, headers })
  return Response.json(identity, { headers })
}
