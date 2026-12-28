import type { ConfigService } from '@nestjs/config';
import { orchestratorSecretHeader } from '@rebroid/core/access/headers';
import type { BrowserCredentials } from './browser-credentials';

/**
 * What an internal web route said. `unreachable` is no answer at all: a
 * network error, a timeout, an abort or a 5xx. `refused` is any other answer
 * without a readable body.
 */
export type WebInternalAnswer =
  | { state: 'answered'; body: unknown }
  | { state: 'refused' }
  | { state: 'unreachable' };

const parseBody = (text: string): WebInternalAnswer => {
  try {
    return { state: 'answered', body: JSON.parse(text) as unknown };
  } catch {
    return { state: 'refused' };
  }
};

/**
 * Asks an internal web route to act for a browser's session, presenting the
 * service secret, or without credentials for no browser. `extraHeaders` name
 * what the route is asked about; they never replace the credentials.
 * Nothing is logged: the request and response can include account credentials.
 */
export const requestWebInternal = async (
  config: ConfigService,
  path: string,
  credentials: BrowserCredentials | null,
  {
    signal,
    extraHeaders,
    timeoutMs = 2_000,
  }: {
    signal?: AbortSignal;
    extraHeaders?: Readonly<Record<string, string>>;
    timeoutMs?: number;
  } = {},
): Promise<WebInternalAnswer> => {
  try {
    const secret = config.getOrThrow<string>('app.sharedSecret');
    const web = config.getOrThrow<string>('app.webInternalUrl');
    const timeout = AbortSignal.timeout(timeoutMs);
    const response = await fetch(new URL(path, web), {
      headers: {
        ...extraHeaders,
        ...(credentials && {
          cookie: credentials.cookie,
          'x-forwarded-host': credentials.host,
          'x-forwarded-proto': 'https',
        }),
        [orchestratorSecretHeader]: secret,
      },
      // Not followed; `error` would make a redirect look like a network error.
      redirect: 'manual',
      cache: 'no-store',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (response.ok) return parseBody(await response.text());
    await response.body?.cancel();
    return { state: response.status >= 500 ? 'unreachable' : 'refused' };
  } catch {
    return { state: 'unreachable' };
  }
};

/** `requestWebInternal` for callers that treat every failure alike: the JSON body, or null. */
export const askWebInternal = async (
  ...request: Parameters<typeof requestWebInternal>
): Promise<unknown> => {
  const answer = await requestWebInternal(...request);
  return answer.state === 'answered' ? answer.body : null;
};
