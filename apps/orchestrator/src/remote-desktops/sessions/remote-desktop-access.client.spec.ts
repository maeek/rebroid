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
  const fetched = jest.spyOn(globalThis, 'fetch').mockImplementation(answer);
  return {
    fetched,
    result: client.check(
      { ...session, ...changes },
      { host: 'rebroid.test', cookie: 'a=b' },
    ),
  };
};
const answering = (body: object) => () => Promise.resolve(Response.json(body));

afterEach(() => jest.restoreAllMocks());

it('asks with the browser’s cookie, and names the account, its sign-in and the desktop', async () => {
  const { fetched, result } = check(answering(access));
  await expect(result).resolves.toEqual({
    state: 'granted',
    identity: {
      userId: 'alice',
      accountSessionId: session.accountSessionId,
    },
  });
  const [url, init] = fetched.mock.calls[0];
  expect(String(url)).toBe(
    'http://web.test:3000/api/internal/remote-desktops/authorize',
  );
  expect(init?.headers).toMatchObject({
    cookie: 'a=b',
    'x-forwarded-host': 'rebroid.test',
    'x-orchestrator-secret': 'secret',
    'x-rebroid-remote-desktop-user': 'alice',
    'x-rebroid-remote-desktop-account-session': session.accountSessionId,
    'x-rebroid-remote-desktop-id': 'desktop',
  });
});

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

it.each([
  ['refused', 403],
  ['unreachable', 503],
])('is %s when web answers %s', async (state, status) => {
  const { result } = check(() =>
    Promise.resolve(new Response(null, { status })),
  );
  await expect(result).resolves.toEqual({ state });
});
