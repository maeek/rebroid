import { signOut } from '@/server/auth/sign-in'
import { runRouteHandler } from '@/server/http/route-handler'

export const POST = () => runRouteHandler(signOut, { headers: { 'Cache-Control': 'no-store' } })
