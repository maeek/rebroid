import { NextRequest, NextResponse } from 'next/server'
import { orchestratorApkUploadsClient } from '@/server/orchestrator/applications/apk-client'
import { consumeRateLimit } from '@/server/rate-limit/in-memory'
import { getApkRouteUser } from '../apk-route-auth'

const noCache = { headers: { 'cache-control': 'no-store' } }

export const GET = async (request: NextRequest) => {
  const { user, response } = await getApkRouteUser()
  if (response) return response

  const sha256 = request.nextUrl.searchParams.get('sha256')?.trim() ?? ''
  if (!/^[a-fA-F0-9]{64}$/.test(sha256)) {
    return NextResponse.json({ message: 'Valid SHA-256 hash is required' }, { status: 400 })
  }
  if (!consumeRateLimit(`apk-lookup:${user.ownerUserId}`, 20, 15 * 60_000)) {
    return NextResponse.json(null, noCache)
  }

  try {
    const uploaded = await orchestratorApkUploadsClient.lookupUploadedApk(sha256.toLowerCase(), user.ownerUserId)
    return NextResponse.json(uploaded, noCache)
  } catch {
    return NextResponse.json(null, noCache)
  }
}
