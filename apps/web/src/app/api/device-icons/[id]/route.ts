import { NextResponse } from 'next/server'
import { readStoredAppIcon } from '@/server/app-icons/store'
import { PublicActionError } from '@/server/errors/public-action-error'
import { runResponseRouteHandler } from '@/server/http/route-handler'
import { getAccessibleApplication } from '@/server/orchestrator/applications/actions/common/action-helpers'

export const GET = (_request: Request, { params }: { params: Promise<{ id: string }> }) =>
  runResponseRouteHandler(async () => {
    const { id } = await params
    await getAccessibleApplication(id, { response: 'api' })
    const icon = await readStoredAppIcon(id)
    if (!icon) throw new PublicActionError('Icon not found.', { code: 'not_found', status: 404 })

    return new NextResponse(icon.buffer, {
      headers: {
        'content-type': icon.mimeType,
        'cache-control': 'private, no-store'
      }
    })
  })
