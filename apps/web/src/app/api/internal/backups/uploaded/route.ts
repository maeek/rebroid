import { hasInternalSecret } from '@/server/auth/internal-secret'
import { parseStoredBackupUpload, recordStoredBackupUpload } from '@/server/backups/transfer-authorization'

/** The orchestrator reports here a browser upload it stored after this app authorized it. */
export const POST = async (request: Request) => {
  const headers = { 'Cache-Control': 'no-store' }
  if (!hasInternalSecret(request.headers)) return new Response(null, { status: 401, headers })

  const upload = parseStoredBackupUpload(await request.json().catch(() => null))
  if (!upload) return new Response(null, { status: 400, headers })

  recordStoredBackupUpload(upload)
  return new Response(null, { status: 204, headers })
}
