import { randomUUID } from 'node:crypto'
import 'server-only'
import { normalizeRequestId } from '@/server/observability/request-id'
import { actionError } from '@/shared/actions/action-result'
import type { NextRequest } from 'next/server'

const unsafeMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
const firstHeaderValue = (value: string | null) => value?.split(',')[0]?.trim() || null

type AddressedRequest = { headers: Headers; nextUrl: Pick<NextRequest['nextUrl'], 'host' | 'protocol'> }

export const requestOrigin = (request: AddressedRequest) => {
  const host =
    firstHeaderValue(request.headers.get('x-forwarded-host')) ??
    firstHeaderValue(request.headers.get('host')) ??
    request.nextUrl.host
  const protocol =
    firstHeaderValue(request.headers.get('x-forwarded-proto')) ?? request.nextUrl.protocol.replace(/:$/, '')

  if (!host || (protocol !== 'http' && protocol !== 'https')) return null

  try {
    return new URL(`${protocol}://${host}`).origin
  } catch {
    return null
  }
}

/**
 * Whether a request may change something: it comes from a page of Rebroid, or from no page and without a cookie, as
 * programs with an API token do. It covers Server Actions as well, whose own check in Next lets a request without an
 * origin through. A webhook is open to every origin: its address is the secret, and it reads no cookie.
 */
export const csrfRequestIsAllowed = (request: NextRequest) => {
  if (!unsafeMethods.has(request.method) || request.nextUrl.pathname.startsWith('/hooks/')) return true

  const origin = request.headers.get('origin')
  if (!origin) return !request.headers.has('cookie')
  try {
    return new URL(origin).origin === requestOrigin(request)
  } catch {
    return false
  }
}

export const rejectCrossOriginRequest = (request: NextRequest, providedRequestId?: string) => {
  if (csrfRequestIsAllowed(request)) return null
  const requestId = providedRequestId ?? normalizeRequestId(request.headers.get('x-request-id')) ?? randomUUID()
  return Response.json(
    actionError({ message: 'Cross-origin request rejected.', code: 'forbidden', status: 403, requestId }, requestId),
    { status: 403, headers: { 'x-request-id': requestId } }
  )
}
