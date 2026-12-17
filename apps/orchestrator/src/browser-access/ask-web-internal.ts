import type { ConfigService } from '@nestjs/config';
import { orchestratorSecretHeader } from '@rebroid/core/access/headers';
import type { BrowserCredentials } from './browser-credentials';

const timeoutMs = 2_000;

/**
 * Asks an internal web route to act for a browser's session, presenting the
 * service secret. Resolves the JSON body of a successful answer, and null for
 * anything else (refusal, redirect, timeout, abort, unreachable, bad body).
 * `extraHeaders` name what the route is asked about; they never replace the
 * credentials.
 * Nothing is logged: the request and response can include account credentials.
 */
export const askWebInternal = async (
  config: ConfigService,
  path: string,
  credentials: BrowserCredentials,
  signal?: AbortSignal,
  extraHeaders: Readonly<Record<string, string>> = {},
): Promise<unknown> => {
  try {
    const secret = config.getOrThrow<string>('app.sharedSecret');
    const web = config.getOrThrow<string>('app.webInternalUrl');
    const timeout = AbortSignal.timeout(timeoutMs);
    const response = await fetch(new URL(path, web), {
      headers: {
        ...extraHeaders,
        cookie: credentials.cookie,
        'x-forwarded-host': credentials.host,
        'x-forwarded-proto': 'https',
        [orchestratorSecretHeader]: secret,
      },
      redirect: 'error',
      cache: 'no-store',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (response.ok) return (await response.json()) as unknown;
    await response.body?.cancel();
  } catch {
    // Deliberately silent.
  }
  return null;
};
