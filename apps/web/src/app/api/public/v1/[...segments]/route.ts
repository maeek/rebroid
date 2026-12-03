import { dispatchPublicRequest } from '@/server/public-api/dispatch'

async function handle(request: Request, { params }: { params: Promise<{ segments: string[] }> }) {
  return dispatchPublicRequest(request, (await params).segments)
}
export { handle as GET, handle as POST, handle as PATCH, handle as DELETE }
