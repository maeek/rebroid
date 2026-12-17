import { Logger } from '@nestjs/common';
import {
  ConnectionClosedError,
  SshChannelRefusedError,
} from '@rebroid/libvirt-rpc';
import type { SshSession } from '@rebroid/libvirt-rpc/ssh';
import { PassThrough, type Duplex } from 'node:stream';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { HostState } from '../contracts/libvirt-host';
import {
  CONSOLE_SSH_IDLE_MS,
  SshConsoleSessions,
  type ConsoleSshMetricsSink,
} from './ssh-console-sessions';

/** A console SSH session whose channels are PassThrough streams the test can see. */
class FakeSession implements SshSession {
  readonly channels: PassThrough[] = [];
  readonly paths: string[] = [];
  /** What the next `openStreamLocal` calls do, oldest first; empty opens a channel. */
  readonly script: (() => never)[] = [];
  /** Every channel open is refused with this SSH reason, as a sshd that forbids forwarding does. */
  refuseAll: number | null = null;
  closeCalls = 0;
  #close!: () => void;
  readonly closed = new Promise<void>((resolve) => (this.#close = resolve));

  async openStreamLocal(path: string): Promise<Duplex> {
    this.paths.push(path);
    this.script.shift()?.();
    if (this.refuseAll !== null)
      throw new SshChannelRefusedError(this.refuseAll);
    const channel = new PassThrough();
    this.channels.push(channel);
    return channel;
  }

  async close() {
    this.closeCalls += 1;
    for (const channel of this.channels) channel.destroy();
    this.#close();
  }

  /** The connection drops under the session. */
  drop() {
    this.#close();
  }
}

const closedUnderUs = () => {
  throw new ConnectionClosedError('socket-closed', 'gone');
};

const refuse = (reason: number) => () => {
  throw new SshChannelRefusedError(reason);
};

const setup = () => {
  const sessions: FakeSession[] = [];
  const opened = {
    count: 0,
    failWith: null as Error | null,
    onSession: undefined as ((session: FakeSession) => void) | undefined,
    gate: null as Promise<void> | null,
  };
  const listeners = new Set<(hostId: string, state: HostState) => void>();
  const registry = {
    connection: jest.fn((hostId: string) => ({
      openConsoleSession: jest.fn(async () => {
        opened.count += 1;
        await opened.gate;
        if (opened.failWith) throw opened.failWith;
        const session = new FakeSession();
        sessions.push(session);
        opened.onSession?.(session);
        return session;
      }),
      hostId,
    })),
    subscribe: (listener: (hostId: string, state: HostState) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const metrics: jest.Mocked<ConsoleSshMetricsSink> = {
    consoleSshSession: jest.fn(),
    consoleSshChannel: jest.fn(),
  };
  const now = jest.fn(() => new Date('2026-03-04T05:06:07.000Z'));
  const service = new SshConsoleSessions(registry as never, metrics, now);
  service.onModuleInit();
  return { service, sessions, opened, listeners, metrics, registry };
};

const PATH = '/var/lib/libvirt/qemu/domain-1-vm/vnc.sock';

beforeEach(() => {
  Logger.overrideLogger(false);
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('SshConsoleSessions', () => {
  it('opens one session for channels that arrive together and shares it with later ones', async () => {
    const { service, sessions, opened } = setup();
    const [first, second] = await Promise.all([
      service.openChannel('h', PATH),
      service.openChannel('h', '/other.sock'),
    ]);
    const third = await service.openChannel('h', PATH);

    expect(opened.count).toBe(1);
    expect(sessions).toHaveLength(1);
    expect(sessions[0].paths).toEqual([PATH, '/other.sock', PATH]);
    expect(service.status('h').sshSession).toBe('open');
    for (const stream of [first, second, third]) stream.destroy();
  });

  it('keeps a session per host', async () => {
    const { service, sessions } = setup();
    await service.openChannel('a', PATH);
    await service.openChannel('b', PATH);
    expect(sessions).toHaveLength(2);
  });

  it('closes the session 60 s after the last channel closed, and not before', async () => {
    const { service, sessions, metrics } = setup();
    const one = await service.openChannel('h', PATH);
    const two = await service.openChannel('h', PATH);

    one.destroy();
    await jest.advanceTimersByTimeAsync(CONSOLE_SSH_IDLE_MS * 2);
    expect(sessions[0].closeCalls).toBe(0);

    two.destroy();
    await jest.advanceTimersByTimeAsync(0);
    expect(service.status('h').sshSession).toBe('idle');
    await jest.advanceTimersByTimeAsync(CONSOLE_SSH_IDLE_MS - 1);
    expect(sessions[0].closeCalls).toBe(0);
    await jest.advanceTimersByTimeAsync(1);
    expect(sessions[0].closeCalls).toBe(1);
    expect(metrics.consoleSshSession).toHaveBeenLastCalledWith('h', false);
  });

  it('keeps the session when a channel opens inside the idle window, and opens a new one after it closed', async () => {
    const { service, sessions } = setup();
    (await service.openChannel('h', PATH)).destroy();
    await jest.advanceTimersByTimeAsync(CONSOLE_SSH_IDLE_MS - 1_000);
    const again = await service.openChannel('h', PATH);
    await jest.advanceTimersByTimeAsync(CONSOLE_SSH_IDLE_MS * 2);
    expect(sessions).toHaveLength(1);
    expect(sessions[0].closeCalls).toBe(0);

    again.destroy();
    await jest.advanceTimersByTimeAsync(CONSOLE_SSH_IDLE_MS);
    expect(sessions[0].closeCalls).toBe(1);
    const later = await service.openChannel('h', PATH);
    expect(sessions).toHaveLength(2);
    later.destroy();
  });

  it('does not idle out while a channel is still opening', async () => {
    const { service, sessions } = setup();
    (await service.openChannel('h', PATH)).destroy();
    await jest.advanceTimersByTimeAsync(CONSOLE_SSH_IDLE_MS - 1);
    const slow = service.openChannel('h', PATH);
    await jest.advanceTimersByTimeAsync(5);
    await slow;
    expect(sessions[0].closeCalls).toBe(0);
  });

  describe('a host that refuses the channel', () => {
    it.each([1, 3])(
      'is Denied with console_forwarding_refused for SSH reason %i, recorded with its time',
      async (reason) => {
        const { service, sessions, metrics } = setup();
        (await service.openChannel('h', PATH)).destroy();
        sessions[0].script.push(refuse(reason));

        const failure = await service
          .openChannel('h', PATH)
          .catch((error: unknown) => error);

        expect(failure).toBeInstanceOf(LibvirtAdapterError);
        expect(failure).toMatchObject({
          kind: 'Denied',
          reason: 'console_forwarding_refused',
        });
        expect((failure as Error).message).not.toMatch(/ssh|reason code/i);
        expect(service.status('h').lastFailure).toEqual({
          reason: 'console_forwarding_refused',
          at: new Date('2026-03-04T05:06:07.000Z'),
        });
        expect(metrics.consoleSshChannel).toHaveBeenLastCalledWith(
          'h',
          'refused',
        );
      },
    );

    it('forgets the failure once a channel opens again', async () => {
      const { service, sessions } = setup();
      (await service.openChannel('h', PATH)).destroy();
      sessions[0].script.push(refuse(1));
      await expect(service.openChannel('h', PATH)).rejects.toBeDefined();
      expect(service.status('h').lastFailure).not.toBeNull();

      (await service.openChannel('h', PATH)).destroy();
      expect(service.status('h').lastFailure).toBeNull();
    });

    it('keeps the session for the other channels', async () => {
      const { service, sessions } = setup();
      const alive = await service.openChannel('h', PATH);
      sessions[0].script.push(refuse(1));
      await expect(service.openChannel('h', '/x')).rejects.toBeDefined();
      expect(sessions[0].closeCalls).toBe(0);
      expect(alive.destroyed).toBe(false);
    });
  });

  describe('a refusal that looks like a socket that cannot be connected (SSH reason 2, as OpenSSH answers both)', () => {
    it('is a forwarding refusal when no libvirt socket can be reached through the session either', async () => {
      const { service, sessions } = setup();
      (await service.openChannel('h', PATH)).destroy();
      sessions[0].refuseAll = 2;

      await expect(service.openChannel('h', PATH)).rejects.toMatchObject({
        kind: 'Denied',
        reason: 'console_forwarding_refused',
      });
      expect(service.status('h').lastFailure).toEqual({
        reason: 'console_forwarding_refused',
        at: new Date('2026-03-04T05:06:07.000Z'),
      });
      expect(sessions[0].paths.slice(-4)).toEqual([
        PATH,
        '/var/run/libvirt/libvirt-sock',
        '/var/run/libvirt/virtproxyd-sock',
        '/var/run/libvirt/virtqemud-sock',
      ]);
    });

    it('is a lost connection, not a refusal, when a libvirt socket opens: forwarding works and the target does not', async () => {
      const { service, sessions, metrics } = setup();
      (await service.openChannel('h', PATH)).destroy();
      sessions[0].script.push(refuse(2));

      await expect(service.openChannel('h', PATH)).rejects.toMatchObject({
        kind: 'ConnectionLost',
      });

      expect(service.status('h').lastFailure).toBeNull();
      expect(metrics.consoleSshChannel).toHaveBeenLastCalledWith('h', 'failed');
      // The probe's channel is closed at once.
      expect(sessions[0].paths.at(-1)).toBe('/var/run/libvirt/libvirt-sock');
      expect(sessions[0].channels.at(-1)?.destroyed).toBe(true);
    });

    it('opens the next libvirt socket when the first one is not there', async () => {
      const { service, sessions } = setup();
      (await service.openChannel('h', PATH)).destroy();
      sessions[0].script.push(refuse(2), refuse(2));

      await expect(service.openChannel('h', PATH)).rejects.toMatchObject({
        kind: 'ConnectionLost',
      });
      expect(sessions[0].paths.slice(-3)).toEqual([
        PATH,
        '/var/run/libvirt/libvirt-sock',
        '/var/run/libvirt/virtproxyd-sock',
      ]);
    });
  });

  it('is ConnectionLost for SSH reason 4 (resource shortage), without probing', async () => {
    const { service, sessions } = setup();
    (await service.openChannel('h', PATH)).destroy();
    sessions[0].script.push(refuse(4));
    await expect(service.openChannel('h', PATH)).rejects.toMatchObject({
      kind: 'ConnectionLost',
    });
    expect(service.status('h').lastFailure).toBeNull();
    expect(sessions[0].paths.at(-1)).toBe(PATH);
  });

  it('replaces a session that died under the caller', async () => {
    const { service, sessions } = setup();
    (await service.openChannel('h', PATH)).destroy();
    sessions[0].script.push(closedUnderUs);

    const stream = await service.openChannel('h', PATH);

    expect(sessions).toHaveLength(2);
    expect(sessions[1].paths).toEqual([PATH]);
    stream.destroy();
  });

  it('gives up with ConnectionLost when the replacement dies too', async () => {
    const { service, sessions, opened } = setup();
    (await service.openChannel('h', PATH)).destroy();
    sessions[0].script.push(closedUnderUs);
    opened.onSession = (session) => session.script.push(closedUnderUs);

    await expect(service.openChannel('h', PATH)).rejects.toMatchObject({
      kind: 'ConnectionLost',
    });
    expect(sessions).toHaveLength(2);
  });

  it('opens a new session after the connection dropped, closing the channels of the old one', async () => {
    const { service, sessions } = setup();
    const channel = await service.openChannel('h', PATH);
    sessions[0].drop();
    await jest.advanceTimersByTimeAsync(0);
    channel.destroy();

    (await service.openChannel('h', PATH)).destroy();
    expect(sessions).toHaveLength(2);
  });

  it('shares a failed session open with every waiting caller and tries again later', async () => {
    const { service, opened, sessions } = setup();
    opened.failWith = new LibvirtAdapterError('HostUnavailable');
    const results = await Promise.allSettled([
      service.openChannel('h', PATH),
      service.openChannel('h', PATH),
    ]);
    expect(results.map((result) => result.status)).toEqual([
      'rejected',
      'rejected',
    ]);
    expect(opened.count).toBe(1);
    expect(results[0]).toMatchObject({
      reason: { kind: 'HostUnavailable' },
    });

    opened.failWith = null;
    (await service.openChannel('h', PATH)).destroy();
    expect(sessions).toHaveLength(1);
  });

  it('rejects with the abort reason while the session opens and keeps the session for the others', async () => {
    const { service, opened, sessions } = setup();
    let release!: () => void;
    opened.gate = new Promise<void>((resolve) => (release = resolve));
    const controller = new AbortController();
    const aborted = service.openChannel('h', PATH, controller.signal);
    const patient = service.openChannel('h', PATH);
    const reason = new Error('left');
    controller.abort(reason);
    await expect(aborted).rejects.toBe(reason);

    release();
    (await patient).destroy();
    expect(opened.count).toBe(1);
    expect(sessions).toHaveLength(1);
  });

  it('closes a session 60 s after it opened when every opener had given up by then', async () => {
    const { service, opened, sessions } = setup();
    let release!: () => void;
    opened.gate = new Promise<void>((resolve) => (release = resolve));
    const controller = new AbortController();
    const aborted = service.openChannel('h', PATH, controller.signal);
    controller.abort(new Error('left'));
    await expect(aborted).rejects.toThrow('left');

    release();
    await jest.advanceTimersByTimeAsync(0);
    expect(sessions).toHaveLength(1);
    expect(service.status('h').sshSession).toBe('idle');
    await jest.advanceTimersByTimeAsync(CONSOLE_SSH_IDLE_MS - 1);
    expect(sessions[0].closeCalls).toBe(0);
    await jest.advanceTimersByTimeAsync(1);
    expect(sessions[0].closeCalls).toBe(1);
  });

  it('closes the session and its channels when the host is disabled, and forgets its failure', async () => {
    const { service, sessions, listeners } = setup();
    const channel = await service.openChannel('h', PATH);
    for (const listener of listeners) listener('h', { state: 'disabled' });
    await jest.advanceTimersByTimeAsync(0);

    expect(sessions[0].closeCalls).toBe(1);
    expect(channel.destroyed).toBe(true);
    expect(service.status('h')).toEqual({
      lastFailure: null,
      sshSession: 'idle',
    });
  });

  it('closes a session that finished opening after its host was disabled, and rejects the waiters', async () => {
    const { service, opened, sessions, listeners } = setup();
    let release!: () => void;
    opened.gate = new Promise<void>((resolve) => (release = resolve));
    const first = service.openChannel('h', PATH);
    const second = service.openChannel('h', PATH);
    const results = Promise.allSettled([first, second]);
    for (const listener of listeners) listener('h', { state: 'disabled' });
    await jest.advanceTimersByTimeAsync(0);

    release();
    const settled = await results;

    expect(settled.map(({ status }) => status)).toEqual([
      'rejected',
      'rejected',
    ]);
    expect(sessions).toHaveLength(1);
    expect(sessions[0].closeCalls).toBe(1);
    expect(service.status('h').sshSession).toBe('idle');
  });

  it('closes every session when the module is destroyed', async () => {
    const { service, sessions } = setup();
    await service.openChannel('a', PATH);
    await service.openChannel('b', PATH);
    await service.onModuleDestroy();
    expect(sessions.map((session) => session.closeCalls)).toEqual([1, 1]);
  });

  it('reports an idle host that was never used', () => {
    const { service } = setup();
    expect(service.status('never')).toEqual({
      lastFailure: null,
      sshSession: 'idle',
    });
  });
});
