import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { runRouteHandler } from '@/server/http/route-handler'
import {
  readApplicationRuntimeSnapshot,
  type RuntimeSnapshotRead
} from '@/server/orchestrator/applications/runtime-snapshot-query'

type RouteContext = { params: Promise<{ id: string }> }

// The browser keeps the last image and revalidates it, so an unchanged screen costs no transfer.
const cacheControl = 'private, no-cache'

export const GET = async (request: Request, context: RouteContext) => {
  let read: RuntimeSnapshotRead | undefined
  const response = await runRouteHandler(async () => {
    const id = z.uuid().safeParse((await context.params).id)
    if (!id.success) {
      throw new PublicActionError('Invalid application ID.', { code: 'validation', status: 400 })
    }
    read = await readApplicationRuntimeSnapshot(id.data, request.signal, request.headers.get('if-none-match'))
    return read.snapshot
  })
  if (read?.etag && !read.snapshot) {
    return new Response(null, { status: 304, headers: { etag: read.etag, 'cache-control': cacheControl } })
  }
  if (read?.etag) response.headers.set('etag', read.etag)
  response.headers.set('cache-control', read?.etag ? cacheControl : 'private, no-store')
  return response
}
