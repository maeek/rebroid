import { apkLookupQuerySchema } from '@rebroid/core/contracts/apks'
import { NextRequest } from 'next/server'
import { PublicActionError } from '@/server/errors/public-action-error'
import { runResponseRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput } from '@/server/http/route-input'
import { orchestratorApkUploadsClient } from '@/server/orchestrator/applications/apk-client'
import { consumeRateLimit } from '@/server/rate-limit/in-memory'
import { requireApkUploader } from '../apk-route-auth'

// The client treats any failure as "not saved yet" and uploads the file instead.
export const GET = (request: NextRequest) =>
  runResponseRouteHandler(async () => {
    const user = await requireApkUploader()
    const sha256 = parseRouteInput(
      apkLookupQuerySchema.shape.sha256,
      request.nextUrl.searchParams.get('sha256')?.trim(),
      'Valid SHA-256 hash is required.'
    ).toLowerCase()
    if (!consumeRateLimit(`apk-lookup:${user.ownerUserId}`, 20, 15 * 60_000)) {
      throw new PublicActionError('Too many APK lookups. Try again later.', { code: 'rate_limited', status: 429 })
    }
    const uploaded = await orchestratorApkUploadsClient.lookupUploadedApk(sha256, user.ownerUserId)
    return Response.json(uploaded, { headers: { 'cache-control': 'no-store' } })
  })
