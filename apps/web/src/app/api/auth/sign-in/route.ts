import { signInWithPassword } from '@/server/auth/sign-in'
import { runRouteHandler } from '@/server/http/route-handler'

export const POST = (request: Request) =>
  runRouteHandler(async () => signInWithPassword(await request.json().catch(() => null), request.headers), {
    fallbackMessage: 'Could not sign in.',
    headers: { 'Cache-Control': 'no-store' }
  })
