import { runRouteHandler } from '@/server/http/route-handler'
import { readRouteJson } from '@/server/http/route-input'
import { changeSavedSignIn, deleteSavedSignIn } from '@/server/orchestrator/saved-sign-ins/sign-ins'

type Context = { params: Promise<{ id: string }> }

export const PATCH = (request: Request, { params }: Context) =>
  runRouteHandler(async () => changeSavedSignIn((await params).id, await readRouteJson(request)))

export const DELETE = (_request: Request, { params }: Context) =>
  runRouteHandler(async () => {
    await deleteSavedSignIn((await params).id)
    return null
  })
