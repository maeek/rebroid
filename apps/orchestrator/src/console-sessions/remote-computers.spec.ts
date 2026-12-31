import { describe, it, expect, vi } from 'vitest';
import type { Duplex } from 'node:stream';
import type { ConsoleCloseReason } from './console-close-reasons';
import { attemptLimits } from './connection-attempts';
import { RemoteComputers } from './remote-computers';
import type { RemoteExchange, ServeRemoteOptions } from './remote-exchange';
import type { SshFiles } from './ssh/ssh-files';

const computer = { host: 'pc.test', port: 22 };
const session = { id: 'one', userId: 'ada', askSignIn: false, desktop: 'pc' };
const relayDown = new Error('The relay is away.');

const setup = () => {
  const computers = new RemoteComputers<typeof session>(
    (error) => error === relayDown,
  );
  const signIn = vi.fn(async () => null);
  /** Serves a session whose exchange does what the test says. */
  const serve = (
    exchange: (options: ServeRemoteOptions) => Promise<ConsoleCloseReason>,
    {
      open = async () => ({}) as Duplex,
      as = session,
    }: { open?: () => Promise<Duplex>; as?: typeof session } = {},
  ) =>
    computers.serve(
      as,
      computer,
      { serve: exchange, end: () => {} } satisfies RemoteExchange,
      {
        open,
        signIn,
        onEstablished: () => {},
      } as unknown as Omit<ServeRemoteOptions, 'onFiles'>,
    );
  return { computers, serve, signIn };
};

describe(RemoteComputers.name, () => {
  it('holds a relay that is away against nobody', async () => {
    const { computers, serve } = setup();
    for (let failed = 0; failed < attemptLimits.failures; failed += 1)
      await expect(
        serve(
          async ({ open }) => {
            await open(new AbortController().signal).catch(() => {});
            return 'upstream_failed';
          },
          { open: () => Promise.reject(relayDown) },
        ),
      ).resolves.toBe('upstream_failed');
    expect(computers.allows('ada', computer)).toBe(true);
  });

  it('forgets the failures once a session opened, and keeps its reason', async () => {
    const { computers, serve } = setup();
    for (let failed = 1; failed < attemptLimits.failures; failed += 1)
      await serve(async () => 'sign_in_refused');
    await expect(
      serve(async ({ onEstablished }) => {
        onEstablished();
        return 'upstream_failed';
      }),
    ).resolves.toBe('upstream_failed');
    await serve(async () => 'sign_in_refused');
    expect(computers.allows('ada', computer)).toBe(true);
  });

  it('remembers what became of the last connections of an account', async () => {
    const { computers, serve } = setup();
    await serve(async ({ onMethods }) => {
      onMethods?.(['publickey', 'not a name\n']);
      return 'sign_in_refused';
    });
    // Whoever closed it knows why.
    await serve(async () => 'closed');
    await serve(async ({ onEstablished }) => {
      onEstablished();
      return 'upstream_failed';
    });
    const at = expect.any(String) as string;
    expect(computers.recentAttempts('ada', computer)).toEqual([
      { at, problem: null, methods: null },
      { at, problem: 'sign_in_refused', methods: ['publickey'] },
    ]);
    expect(computers.recentAttempts('bob', computer)).toEqual([]);
  });

  it('gives the files of an open terminal to its own account only', async () => {
    const { computers, serve } = setup();
    const files = {} as SshFiles;
    await serve(async ({ onFiles, onEstablished }) => {
      onFiles(files);
      onEstablished();
      return 'closed';
    });
    const isPc = ({ desktop }: typeof session) => desktop === 'pc';
    const notOpen = 'The connection is not open.';
    expect(computers.filesOf('ada', 'one', isPc)).toBe(files);
    expect(() => computers.filesOf('bob', 'one', isPc)).toThrow(notOpen);
    expect(() => computers.filesOf('ada', 'two', isPc)).toThrow(notOpen);
    expect(() => computers.filesOf('ada', 'one', () => false)).toThrow(notOpen);
    computers.release(session);
    expect(() => computers.filesOf('ada', 'one', isPc)).toThrow(notOpen);
  });
});
