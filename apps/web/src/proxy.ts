import { randomUUID } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { rejectCrossOriginRequest, requestOrigin } from '@/server/http/csrf'
import { streamOrigin } from '@/server/http/stream-origin'
import { normalizeRequestId } from '@/server/observability/request-id'
import { requiredPasswordChangePath, safeReturnPath } from '@/shared/model/auth-return-path'

/** Only containers of Rebroid's own host have a terminal. */
const terminalPage = /^\/admin\/docker\/containers\/local\/[^/]+\/terminal$/

const contentSecurityPolicy = (nonce: string, streamSource: string | null, terminalSource?: string) =>
  [
    "default-src 'self'",
    // Remote Desktop's player is WebAssembly, which its package reads from a `data:` URL.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval'${process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    `connect-src 'self'${terminalSource ? ` ${terminalSource}` : ''} data:`,
    "worker-src 'self' blob:",
    // Container workspaces are shown in a frame of their own origin. A player survives client navigation, so every
    // page allows it.
    `frame-src 'self'${streamSource ? ` ${streamSource}` : ''}`,
    "frame-ancestors 'self'",
    "form-action 'self'",
    "object-src 'none'",
    "base-uri 'self'"
  ].join('; ')

export const proxy = (request: NextRequest) => {
  const requestId = normalizeRequestId(request.headers.get('x-request-id')) ?? randomUUID()
  const rejection = rejectCrossOriginRequest(request, requestId)
  if (rejection) return rejection
  const nonce = Buffer.from(randomUUID()).toString('base64')
  const origin = requestOrigin(request)
  const terminalSource =
    terminalPage.test(request.nextUrl.pathname) && origin && /^https:\/\/[a-z0-9.:[\]-]+$/i.test(origin)
      ? `${origin.replace(/^https:/, 'wss:')}/terminal/docker/containers/`
      : undefined
  const policy = contentSecurityPolicy(nonce, streamOrigin(origin), terminalSource)
  const headers = new Headers(request.headers)
  const returnTo = safeReturnPath(
    request.nextUrl.pathname === requiredPasswordChangePath
      ? request.nextUrl.searchParams.get('returnTo')
      : request.nextUrl.pathname + request.nextUrl.search
  )
  headers.delete('x-console-return-to')
  if (returnTo) headers.set('x-console-return-to', returnTo)
  headers.set('x-nonce', nonce)
  headers.set('x-request-id', requestId)
  headers.set(
    'x-pathname',
    request.nextUrl.pathname.startsWith('/hooks/') ? '/hooks/[redacted]' : request.nextUrl.pathname
  )
  headers.set('Content-Security-Policy', policy)

  const response = NextResponse.next({ request: { headers } })
  response.headers.set('Content-Security-Policy', policy)
  response.headers.set('x-request-id', requestId)
  return response
}

export const config = {
  matcher: [
    // Next.js clones bodies matched by Proxy. These routes check CSRF themselves and stream uploads.
    '/api/((?!(?:apks/upload|public/v1/apks/upload|runtime-images/build-context/upload|bff/devices/[^/]+/runtime/files/upload)/?$).*)',
    {
      source: '/((?!api/|_next/static|_next/image|favicon.ico).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' }
      ]
    }
  ]
}
