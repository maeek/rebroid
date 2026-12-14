import 'server-only'
import { z } from 'zod'
import { hasInternalSecret } from '@/server/auth/internal-secret'

/** Internal routes answer the orchestrator directly; nothing on the way may cache their answer. */
export const internalRouteHeaders = { 'Cache-Control': 'no-store' } as const

/** An empty no-store response, the usual answer of an internal route. */
export const internalStatus = (status: number) => new Response(null, { status, headers: internalRouteHeaders })

/** The account an internal request acts for. */
export const internalOwnerUserId = z.string().min(1).max(200)

/** Reads a JSON body for a parser that rejects `null`; an unreadable body becomes `null`. */
export const readInternalJson = (request: Request): Promise<unknown> => request.json().catch(() => null)

type InternalRoute<T> =
  | { input?: undefined; handle: () => Response | Promise<Response> }
  | {
      /** Returns the parsed input, or null when the request is invalid. */
      input: (request: Request) => T | null | Promise<T | null>
      handle: (input: T) => Response | Promise<Response>
    }

/**
 * Runs an orchestrator-only route: a request without the shared secret gets 401, then input the route cannot
 * parse gets 400, both empty and no-store, before the handler runs.
 */
export async function runInternalRoute<T>(request: Request, route: InternalRoute<T>): Promise<Response> {
  if (!hasInternalSecret(request.headers)) return internalStatus(401)
  if (!route.input) return route.handle()
  const input = await route.input(request)
  if (input === null) return internalStatus(400)
  return route.handle(input)
}
