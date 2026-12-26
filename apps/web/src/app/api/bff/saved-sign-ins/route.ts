import { runRouteHandler } from '@/server/http/route-handler'
import { readRouteJson } from '@/server/http/route-input'
import { createSavedSignIn, readSavedSignIns } from '@/server/orchestrator/saved-sign-ins/sign-ins'

export const GET = () => runRouteHandler(readSavedSignIns)

export const POST = (request: Request) => runRouteHandler(async () => createSavedSignIn(await readRouteJson(request)))
