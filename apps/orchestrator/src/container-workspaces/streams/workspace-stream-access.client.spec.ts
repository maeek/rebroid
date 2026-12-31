import { it, expect, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { WorkspaceStreamAccessClient } from './workspace-stream-access.client';

const account = {
  userId: 'alice',
  accountSessionId: '11111111-1111-4111-8111-111111111111',
};
const session = { ...account, workspaceId: 'w', rights: { control: true } };
const granted = { ...account, rights: { control: true } };

const client = new WorkspaceStreamAccessClient(
  new ConfigService({
    app: { sharedSecret: 'secret', webInternalUrl: 'http://web.test:3000' },
  }),
);
const check = (
  fetched: () => Promise<Response>,
  asked = session,
  signal = new AbortController().signal,
) => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(fetched);
  return client.check(asked, signal);
};
const answering = (body: unknown) => async () => Response.json(body);

it.each<[string, () => Promise<Response>]>([
  ['a 401', async () => new Response(null, { status: 401 })],
  ['a 403', async () => new Response(null, { status: 403 })],
  ['a redirect', async () => new Response(null, { status: 302 })],
  ['no body', async () => new Response(null, { status: 204 })],
  ['a body that is not JSON', async () => new Response('<html>')],
  ['no rights', answering(account)],
  ['fewer rights', answering({ ...granted, rights: { control: false } })],
  ['another account', answering({ ...granted, userId: 'bob' })],
  [
    'another sign-in',
    answering({
      ...granted,
      accountSessionId: '22222222-2222-4222-8222-222222222222',
    }),
  ],
])('is refused for %s', async (_what, fetched) => {
  expect(await check(fetched)).toEqual({ state: 'refused' });
});
