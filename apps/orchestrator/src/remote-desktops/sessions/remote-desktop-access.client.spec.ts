import { it, expect, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { RemoteDesktopAccessClient } from './remote-desktop-access.client';

const session = {
  userId: 'alice',
  accountSessionId: '11111111-1111-4111-8111-111111111111',
  desktopId: 'desktop',
  ownerUserId: 'alice',
};
const access = {
  userId: 'alice',
  accountSessionId: session.accountSessionId,
  open: true,
  scope: 'owner',
};
const client = new RemoteDesktopAccessClient(
  new ConfigService({
    app: { sharedSecret: 'secret', webInternalUrl: 'http://web.test:3000' },
  }),
);
const check = (
  answer: () => Promise<Response>,
  changes: Partial<typeof session> = {},
) => {
  const fetched = vi.spyOn(globalThis, 'fetch').mockImplementation(answer);
  return {
    fetched,
    result: client.check(
      { ...session, ...changes },
      { host: 'rebroid.test', cookie: 'a=b' },
    ),
  };
};
const answering = (body: object) => () => Promise.resolve(Response.json(body));

it.each([
  ['another account', { userId: 'bob' }],
  [
    'another sign-in',
    { accountSessionId: '22222222-2222-4222-8222-222222222222' },
  ],
  ['an account that may not open them any more', { open: false }],
  ['an unreadable answer', { scope: 'some' }],
])('refuses %s', async (_what, changes) => {
  const { result } = check(answering({ ...access, ...changes }));
  await expect(result).resolves.toEqual({ state: 'refused' });
});

it('lets only an administrator use what belongs to somebody else', async () => {
  const ofBob = { ownerUserId: 'bob' };
  await expect(check(answering(access), ofBob).result).resolves.toEqual({
    state: 'refused',
  });
  await expect(
    check(answering({ ...access, scope: 'all' }), ofBob).result,
  ).resolves.toMatchObject({ state: 'granted' });
});
