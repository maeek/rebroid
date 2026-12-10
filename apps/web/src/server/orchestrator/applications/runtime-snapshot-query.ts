import 'server-only'
import { z } from 'zod'
import { getCurrentUser } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { OrchestratorRequestError, responseRequest } from '@/server/orchestrator/request'
import { hasPermission } from '@/shared/permissions/permissions'
import type { ApplicationRuntimeSnapshot } from '@/shared/contracts/application'

const snapshotSchema = z.object({
  mimeType: z.literal('image/webp'),
  dataUrl: z
    .string()
    .max(512 * 1024)
    .regex(/^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/),
  capturedAt: z.iso.datetime()
})

const etagPattern = /^"[a-f0-9]{64}"$/

// Response compression can weaken the tag on its way to the browser; the image it names is the same.
const requestedEtag = (ifNoneMatch?: string | null) => {
  const tag = ifNoneMatch?.trim().replace(/^W\//, '')
  return tag && etagPattern.test(tag) ? tag : null
}

/** `snapshot: null` means the caller already holds the image named by `etag`. */
export type RuntimeSnapshotRead = { etag: string | null; snapshot: ApplicationRuntimeSnapshot | null }

export const readApplicationRuntimeSnapshot = async (
  id: string,
  signal?: AbortSignal,
  ifNoneMatch?: string | null
): Promise<RuntimeSnapshotRead> => {
  const account = await getCurrentUser('api')
  if (!hasPermission(account.effectivePermissions, 'applications:capture-screenshot')) {
    throw new PublicActionError('You do not have permission to view application snapshots.', {
      code: 'forbidden',
      status: 403
    })
  }
  const requested = requestedEtag(ifNoneMatch)
  const response = await responseRequest(`/devices/${encodeURIComponent(id)}/runtime/snapshot`, {
    headers: {
      'x-rebroid-snapshot-owner': account.id,
      ...(requested ? { 'if-none-match': requested } : {})
    },
    signal,
    redirect: 'error',
    allowNotModified: true
  })
  const header = response.headers.get('etag')
  const etag = header && etagPattern.test(header) ? header : null
  if (response.status === 304) {
    await response.body?.cancel()
    if (!etag) throw new OrchestratorRequestError('The orchestrator returned an invalid response.', 502)
    return { etag, snapshot: null }
  }
  const parsed = snapshotSchema.safeParse(await response.json().catch(() => null))
  if (!parsed.success) throw new OrchestratorRequestError('The orchestrator returned an invalid response.', 502)
  return { etag, snapshot: parsed.data }
}
