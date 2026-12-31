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
  it('says only that a computer did not answer, and stops the account after a few', async () => {
    const { computers, serve } = setup();
    for (let failed = 0; failed < attemptLimits.failures; failed += 1) {
      expect(computers.allows('ada', computer)).toBe(true);
      await expect(serve(async () => 'upstream_failed')).resolves.toBe(
        'remote_target_unreachable',
      );
    }
    expect(computers.allows('ada', computer)).toBe(false);
    expect(computers.allows('ada', { ...computer, port: 23 })).toBe(true);
    expect(computers.allows('bob', computer)).toBe(true);
  });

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

  it('uses the saved sign-in only when the person is not asked', async () => {
    const { serve, signIn } = setup();
    const readSignIn = async (options: ServeRemoteOptions) => {
      await options.signIn();
      return 'closed' as const;
    };
    await serve(readSignIn, { as: { ...session, askSignIn: true } });
    expect(signIn).not.toHaveBeenCalled();
    await serve(readSignIn);
    expect(signIn).toHaveBeenCalledTimes(1);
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
