import { describe, it, expect, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { ConsoleAuthorizationClient } from './console-authorization.client';

const identity = {
  userId: 'alice',
  accountSessionId: '11111111-1111-4111-8111-111111111111',
  capabilities: { control: true, clipboard: false },
};

describe('ConsoleAuthorizationClient', () => {
  const client = new ConsoleAuthorizationClient(
    new ConfigService({
      app: { sharedSecret: 'secret', webInternalUrl: 'http://web.test:3000' },
    }),
  );
  const authorize = (fetched: () => Promise<Response>) => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(fetched);
    return client.authorize(
      { host: 'rebroid.test', cookie: 'a=b' },
      { userId: 'alice', hostId: 'a', uuid: 'b' },
    );
  };

  it('grants with the identity web answers', async () => {
    expect(
      await authorize(() => Promise.resolve(Response.json(identity))),
    ).toEqual({ state: 'granted', identity });
  });

  it.each([
    ['403', () => new Response(null, { status: 403 })],
    ['a redirect', () => new Response(null, { status: 302 })],
    ['a body that is not JSON', () => new Response('<html>')],
    ['a body that is not an identity', () => Response.json({ userId: 'a' })],
  ])('is refused for %s', async (_name, response) => {
    expect(await authorize(() => Promise.resolve(response()))).toEqual({
      state: 'refused',
    });
  });

  it.each([
    ['a 5xx', () => Promise.resolve(new Response(null, { status: 503 }))],
    ['a network error', () => Promise.reject(new TypeError('fetch failed'))],
  ])('is unreachable for %s', async (_name, fetched) => {
    expect(await authorize(fetched)).toEqual({ state: 'unreachable' });
  });
});
