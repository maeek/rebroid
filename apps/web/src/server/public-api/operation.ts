import 'server-only'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import type { authenticateApiToken } from '@/server/auth/api-tokens'
import type { ActionResult } from '@/shared/actions/action-result'
import type { ApiTokenScope } from '@/shared/contracts/api-token'

type OperationContext = {
  actor: Awaited<ReturnType<typeof authenticateApiToken>>
  params: Record<string, string>
  requestId: string
  request: Request
  url: URL
}

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE'
type Contract<B extends z.ZodType> = {
  multipart?: boolean
  body?: B
  query?: z.ZodObject
  response: z.ZodType
  /** What the reference says besides the summary. */
  description?: string
  /** Another scope that the operation needs for some requests. */
  scopeNote?: string
  status?: number
}

export function scopedMethod(method: Method, scope: ApiTokenScope) {
  return <B extends z.ZodType>(
    path: string,
    summary: string,
    contract: Contract<B>,
    handle: (ctx: OperationContext, body: z.output<B>) => unknown
  ) => {
    const inputSchema = contract.body ?? z.undefined()
    const segments = path.slice(1).split('/')
    return {
      method,
      path,
      scope,
      summary,
      ...contract,
      match(parts: string[]) {
        if (parts.length !== segments.length) return null
        const params: Record<string, string> = {}
        for (const [i, segment] of segments.entries()) {
          if (segment.startsWith('{')) {
            if (!/^[a-zA-Z0-9_-]{1,120}$/.test(parts[i])) return null
            params[segment.slice(1, -1)] = parts[i]
          } else if (segment !== parts[i]) return null
        }
        return params
      },
      async execute(ctx: OperationContext, input: unknown) {
        const parsed = inputSchema.safeParse(input)
        if (!parsed.success)
          throw new PublicActionError('The request does not match the documented input.', {
            code: 'validation',
            status: 400
          })
        return contract.response.parse(await handle(ctx, parsed.data as z.output<B>))
      }
    }
  }
}

export function resource(read: ApiTokenScope, write: ApiTokenScope) {
  return {
    get: scopedMethod('GET', read),
    post: scopedMethod('POST', write),
    patch: scopedMethod('PATCH', write),
    delete: scopedMethod('DELETE', write)
  }
}

export async function actionData<T>(result: Promise<ActionResult<T>>) {
  const value = await result
  if (value.ok) return value.data
  throw new PublicActionError(value.error.message, value.error)
}
