import { runRouteHandler } from '@/server/http/route-handler'
import { findSelectableApkBySha256, readSelectableApks } from '@/server/orchestrator/applications/apk-library'

export const GET = (request: Request) =>
  runRouteHandler(() => {
    const params = new URL(request.url).searchParams
    const sha256 = params.get('sha256')
    return sha256 === null ? readSelectableApks(params.get('id')) : findSelectableApkBySha256(sha256)
  })
