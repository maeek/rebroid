import { publicApiDocument } from '@/server/public-api/openapi'

// The public contract depends only on the operation registry for this build.
export const dynamic = 'force-static'

export function GET() {
  return Response.json(publicApiDocument())
}
