import type { IncomingHttpHeaders } from 'node:http';

export interface BrowserCredentials {
  host: string;
  cookie: string;
}

/**
 * The host the browser opened. The edge keeps it in `Host`. In development Next's proxy stands in for the edge: it
 * replaces `Host` and passes the browser's in `x-forwarded-host`, which a page cannot set on a WebSocket.
 */
const publicHost = (headers: IncomingHttpHeaders) => {
  const forwarded = headers['x-forwarded-host'];
  return process.env.NODE_ENV === 'development' && typeof forwarded === 'string'
    ? forwarded
    : headers.host;
};

/**
 * The session cookies and public host of a browser request that the edge sends
 * past web, or null unless it is same-origin with a plain session cookie. A
 * link that the browser opens sends no Origin: only a download may leave it out.
 */
export const browserCredentials = (
  headers: IncomingHttpHeaders,
  { requireOrigin = true }: { requireOrigin?: boolean } = {},
): BrowserCredentials | null => {
  const { origin } = headers;
  const host = publicHost(headers);
  const cookie = headers.cookie
    ?.split(';')
    .map((part) => part.trim())
    .filter((part) =>
      /^(__Secure-)?next-auth\.session-token(?:\.\d+)?=/.test(part),
    )
    .join('; ');
  if (!host || !cookie || !/^[a-z0-9.:[\]-]+$/i.test(host)) return null;
  if (!origin) return requireOrigin ? null : { host, cookie };
  try {
    // nginx selects a configured public host and sets Host on this dedicated route.
    if (origin !== new URL(`https://${host}`).origin) return null;
  } catch {
    return null;
  }
  return { host, cookie };
};
