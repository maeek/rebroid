import { NextRequest } from 'next/server'
import { z } from 'zod'
import { rejectCrossOriginRequest } from '@/server/http/csrf'
import { runRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput } from '@/server/http/route-input'
import { readRuntimeFilePath } from '@/server/orchestrator/applications/runtime-file-path'
import { uploadRuntimeFile } from '@/server/orchestrator/applications/runtime-file-transfers'

type RouteContext = { params: Promise<{ id: string }> }

const overwriteSchema = z.enum(['true', 'false']).default('false')

export const runtime = 'nodejs'

export const POST = (request: NextRequest, context: RouteContext) =>
  rejectCrossOriginRequest(request) ??
  runRouteHandler(async () => {
    const { id } = await context.params
    const path = readRuntimeFilePath(request, 'directory')
    const overwrite =
      parseRouteInput(overwriteSchema, request.nextUrl.searchParams.get('overwrite') ?? 'false') === 'true'
    return uploadRuntimeFile({ id, path, overwrite }, request)
  })
