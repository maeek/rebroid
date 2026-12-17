import type { IncomingHttpHeaders } from 'node:http';

export interface BrowserCredentials {
  host: string;
  cookie: string;
}

/**
 * The session cookies and public host of a browser WebSocket upgrade, or null
 * unless the request is same-origin with a plain session cookie.
 */
export const browserCredentials = (
  headers: IncomingHttpHeaders,
): BrowserCredentials | null => {
  const { host, origin } = headers;
  const cookie = headers.cookie
    ?.split(';')
    .map((part) => part.trim())
    .filter((part) =>
      /^(__Secure-)?next-auth\.session-token(?:\.\d+)?=/.test(part),
    )
    .join('; ');
  if (!host || !origin || !cookie || !/^[a-z0-9.:[\]-]+$/i.test(host))
    return null;
  try {
    // nginx selects a configured public host and sets Host on this dedicated route.
    if (origin !== new URL(`https://${host}`).origin) return null;
  } catch {
    return null;
  }
  return { host, cookie };
};
