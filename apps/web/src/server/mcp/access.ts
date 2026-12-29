import 'server-only'
import { authenticateApiToken } from '@/server/auth/api-tokens'
import { PublicActionError } from '@/server/errors/public-action-error'
import { requireFeature } from '@/server/orchestrator/features'
import { bearerOf } from '@/server/public-api/start-run'
import { consumeRateLimit } from '@/server/rate-limit/in-memory'
import type { ToolCall } from './tool'

/**
 * Lets an assistant in by its token. No browser may ask, whatever page it shows: assistants are programs, and the
 * protocol wants a check against a page that reaches this address under another name.
 */
export const admitAssistant = async (request: Request): Promise<ToolCall> => {
  if (request.headers.has('origin') || request.headers.has('cookie'))
    throw new PublicActionError('Connect with an API token from a program, not from a web page.', {
      code: 'forbidden',
      status: 403
    })
  await requireFeature('feature.mcp', 'api')
  const actor = authenticateApiToken(request, 'machines:control')
  if (!consumeRateLimit('mcp:' + actor.tokenId, 300, 60_000))
    throw new PublicActionError('Too many requests. Wait a minute.', { code: 'rate_limited', status: 429 })
  return { actor, credential: bearerOf(request), signal: request.signal }
}
