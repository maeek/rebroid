import { z } from 'zod'
import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput } from '@/server/http/route-input'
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
    const id = parseRouteInput(z.uuid(), (await context.params).id, 'Invalid application ID.')
    read = await readApplicationRuntimeSnapshot(id, request.signal, request.headers.get('if-none-match'))
    return read.snapshot
  })
  if (read?.etag && !read.snapshot) {
    return new Response(null, { status: 304, headers: { etag: read.etag, 'cache-control': cacheControl } })
  }
  if (read?.etag) response.headers.set('etag', read.etag)
  response.headers.set('cache-control', read?.etag ? cacheControl : 'private, no-store')
  return response
}
