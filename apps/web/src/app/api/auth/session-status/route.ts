import { hasSession } from '@/server/auth/session'

export const GET = async () =>
  new Response(null, { status: (await hasSession()) ? 204 : 401, headers: { 'Cache-Control': 'no-store' } })
