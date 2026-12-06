import { readSelectableApks } from '@/server/orchestrator/applications/apk-library'

const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  try {
    const { extractedIconDataUrl } = await readSelectableApks(id)
    const match = extractedIconDataUrl?.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+=*)$/)
    if (match) {
      return new Response(Buffer.from(match[2], 'base64'), { headers: { ...headers, 'Content-Type': match[1] } })
    }
  } catch {
    // Unavailable packages and packages without artwork share the same fallback.
  }
  return new Response(null, { status: 404, headers })
}
