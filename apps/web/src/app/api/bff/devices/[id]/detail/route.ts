import { z } from 'zod'
import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput } from '@/server/http/route-input'
import { refreshApplicationDetail } from '@/server/orchestrator/applications/application-detail-query'

const detailRevision = z
  .string()
  .regex(/^[a-f0-9]{64}\.[01]$/)
  .nullish()

const detailRequest = z.object({ id: z.uuid(), revision: detailRevision })

export const GET = (request: Request, context: { params: Promise<{ id: string }> }) =>
  runRouteHandler(
    async () => {
      const { id, revision } = parseRouteInput(
        detailRequest,
        { id: (await context.params).id, revision: new URL(request.url).searchParams.get('revision') },
        'Invalid application detail request.'
      )
      return refreshApplicationDetail(id, revision ?? undefined, request.signal)
    },
    { headers: { 'cache-control': 'private, no-store' } }
  )
