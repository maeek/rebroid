import { runRouteHandler } from '@/server/http/route-handler'
import { readJobs } from '@/server/orchestrator/jobs/reads'
import type { NextRequest } from 'next/server'

export const GET = (request: NextRequest) =>
  runRouteHandler(() => readJobs({ before: request.nextUrl.searchParams.get('before') ?? undefined }), {
    headers: { 'cache-control': 'no-store' }
  })
