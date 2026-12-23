import {
  ConnectionClosedError,
  SshAuthenticationError,
  SshHostKeyMismatchError,
} from '@rebroid/libvirt-rpc';
import type { SshSession } from '@rebroid/libvirt-rpc/ssh';
import { HostConnectError, safeReason } from '../connection/host-reasons';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { HostState } from '../contracts/libvirt-host';
import { FakeEventClient } from '../testing/fake-event-client';
import { asClient } from '../testing/fake-libvirt';
import { createSshLibvirt, openConsoleSession } from './create-ssh-libvirt';
import type { SshOpeners } from './ssh-host-transport';

const PINNED = `SHA256:${'B'.repeat(43)}`;
const OTHER = `SHA256:${'C'.repeat(43)}`;

const settle = (ms = 0) => jest.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  jest.useFakeTimers({
    doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
  });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('createSshLibvirt', () => {
  const setup = () => {
    const clients: FakeEventClient[] = [];
    const presented: string[] = [];
    const sshd = { hostKey: PINNED, failure: null as Error | null };
    const host = createSshLibvirt({
      hostId: 'far',
      address: { address: 'kvm.example.com', port: 22, username: 'root' },
      keys: {
        pinnedFingerprint: PINNED,
        pin: async (key) => key,
        presented: (key) => presented.push(key),
        stored: async () => ({ current: 'sealed', pending: null }),
        open: () => 'pem',
        promote: async () => undefined,
      },
      openers: {
        connect: async ({ hostKey }: { hostKey: string }) => {
          if (hostKey !== sshd.hostKey) {
            throw new SshHostKeyMismatchError(sshd.hostKey);
          }
          if (sshd.failure) throw sshd.failure;
          const client = new FakeEventClient();
          clients.push(client);
          return asClient(client);
        },
        session: jest.fn(),
      } as unknown as SshOpeners,
    });
    return { host, sshd, clients, presented };
  };

  it('connects while it runs and closes its connections when it stops', async () => {
    const { host, clients } = setup();
    host.start();
    await settle();

    expect(host.state().state).toBe('connected');
    expect(host.consoleStatus()).toEqual({
      lastFailure: null,
      sshSession: 'idle',
    });

    await host.stop();
    expect(host.state()).toEqual({ state: 'disabled' });
    expect(clients.length).toBeGreaterThan(0);
    expect(clients.every(({ isClosed }) => isClosed)).toBe(true);
  });

  it('reports a changed host key with the key the host presents', async () => {
    const { host, sshd, clients, presented } = setup();
    host.start();
    await settle();

    sshd.hostKey = OTHER;
    for (const client of clients) client.drop();
    await settle(5_000);

    expect(host.state().state).toBe('host-key-changed');
    expect(presented).toContain(OTHER);
    await host.stop();
  });

  it('connects at once when asked to, instead of after the wait', async () => {
    const { host, sshd } = setup();
    sshd.hostKey = OTHER;
    host.start();
    await settle();
    expect(host.state().state).toBe('host-key-changed');

    sshd.hostKey = PINNED;
    await host.reconnect();

    expect(host.state().state).toBe('connected');
    await host.stop();
  });

  it.each([
    [
      'a rejected key',
      new SshAuthenticationError('root'),
      'authentication-failed',
    ],
    [
      'a timeout',
      new ConnectionClosedError('socket-closed', 'timed out', {
        cause: new DOMException('timed out', 'TimeoutError'),
      }),
      'connect-timeout',
    ],
    [
      'a remote exit',
      new ConnectionClosedError('socket-closed', 'exited with code 127'),
      'connection-lost',
    ],
  ])('shows %s as unreachable with a safe reason', async (_, failure, code) => {
    const { host, sshd } = setup();
    sshd.failure = failure;
    host.start();
    await settle();

    expect(host.state()).toMatchObject({
      state: 'unreachable',
      reason: { code },
    });
    expect(JSON.stringify(host.state())).not.toContain('127');
    await host.stop();
  });
});

describe('openConsoleSession', () => {
  const connected: HostState = {
    state: 'connected',
    since: new Date(0),
    info: {
      hostname: 'far',
      libvirtVersion: '10.0.0',
      qemuVersion: '8.2.0',
      kvm: true,
    },
  };
  const session = (): SshSession => ({
    openStreamLocal: jest.fn(),
    openTcp: jest.fn(),
    close: jest.fn(async () => undefined),
    closed: new Promise<void>(() => undefined),
  });
  const open = (
    openSession: () => Promise<SshSession>,
    state: HostState = connected,
  ) => {
    const drop = jest.fn();
    return {
      drop,
      opened: openConsoleSession('far', { state, drop }, { openSession }),
    };
  };

  it('opens none while the host is not connected', async () => {
    const openSession = jest.fn();
    const { opened } = open(openSession, { state: 'disabled' });
    await expect(opened).rejects.toMatchObject({ kind: 'HostUnavailable' });
    expect(openSession).not.toHaveBeenCalled();
  });

  it('answers Timeout after ten seconds and closes a session that opens later', async () => {
    let finish!: (late: SshSession) => void;
    const { opened } = open(
      () => new Promise<SshSession>((resolve) => (finish = resolve)),
    );
    const outcome = expect(opened).rejects.toMatchObject({ kind: 'Timeout' });
    await settle(10_000);
    await outcome;

    const late = session();
    finish(late);
    await settle();
    expect(late.close).toHaveBeenCalled();
  });

  it('is Denied when the key is refused and ConnectionLost for other failures', async () => {
    await expect(
      open(() => Promise.reject(new LibvirtAdapterError('Denied'))).opened,
    ).rejects.toMatchObject({ kind: 'Denied' });
    await expect(
      open(() => Promise.reject(new Error('boom'))).opened,
    ).rejects.toMatchObject({ kind: 'ConnectionLost' });
  });

  it('drops the live connection when the host presents another key', async () => {
    const { drop, opened } = open(() =>
      Promise.reject(
        new HostConnectError(
          'host-key-changed',
          safeReason('host-key-changed'),
        ),
      ),
    );
    await expect(opened).rejects.toMatchObject({ kind: 'HostUnavailable' });
    expect(drop).toHaveBeenCalledTimes(1);
  });
});
