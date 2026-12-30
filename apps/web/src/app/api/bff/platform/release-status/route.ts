import { runRouteHandler } from '@/server/http/route-handler'
import { checkRelease, readReleaseStatus } from '@/server/platform/release-status'

export const GET = () => runRouteHandler(readReleaseStatus, { headers: { 'cache-control': 'no-store' } })

export const POST = () => runRouteHandler(checkRelease, { fallbackMessage: 'Could not check for a new release.' })
