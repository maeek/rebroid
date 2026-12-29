import 'server-only'
import type { toActionError } from '@/server/actions/safe-action'

const statusByCode = {
  validation: 400,
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  runtime_file_exists: 409,
  external_endpoint_not_allowed: 400,
  rate_limited: 429,
  upstream_unavailable: 503,
  upstream_error: 502,
  internal: 500
} as const

/** A refusal as a program that sent an API token reads it. */
export const errorResponse = (
  { code, message, status = statusByCode[code] }: ReturnType<typeof toActionError>,
  requestId: string,
  headers: Headers
) => {
  if (status === 401) headers.set('www-authenticate', 'Bearer realm="Rebroid"')
  return Response.json({ error: { code, message, requestId } }, { status, headers })
}
