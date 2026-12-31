import { describe, it, expect, beforeEach, vi, type Mocked } from 'vitest';
import {
  ConnectionClosedError,
  SshChannelRefusedError,
} from '@rebroid/libvirt-rpc';
import type { SshSession } from '@rebroid/libvirt-rpc/ssh';
import { PassThrough, type Duplex } from 'node:stream';
import { abortable } from '../connection/abortable';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import { GUEST_CONNECT_DEADLINE_MS } from '../guest/guest-sockets';
import {
  CONSOLE_SSH_IDLE_MS,
  SshConsoleSockets,
  type SshConsoleMetrics,
} from './ssh-console-sockets';

/** A console SSH session whose channels are PassThrough streams the test can see. */
class FakeSession implements SshSession {
  readonly channels: PassThrough[] = [];
  readonly paths: string[] = [];
  /** What the next `openStreamLocal` calls do, oldest first; empty opens a channel. */
  readonly script: (() => never)[] = [];
  /** Every channel open is refused with this SSH reason, as a sshd that forbids forwarding does. */
  refuseAll: number | null = null;
  /** The guests' ports that were asked for, as `host:port`. */
  readonly ports: string[] = [];
  /** What the next `openTcp` calls do, oldest first; empty opens a channel. */
  readonly tcpScript: (() => Promise<never>)[] = [];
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

  async openTcp(
    host: string,
    port: number,
    signal: AbortSignal,
  ): Promise<Duplex> {
    this.ports.push(`${host}:${port}`);
    const scripted = this.tcpScript.shift();
    if (scripted) await abortable(scripted(), signal);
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
  const metrics: Mocked<SshConsoleMetrics> = {
    consoleSshSession: vi.fn(),
    consoleSshChannel: vi.fn(),
  };
  const sockets = new SshConsoleSockets(
    'h',
    async () => {
      opened.count += 1;
      await opened.gate;
      if (opened.failWith) throw opened.failWith;
      const session = new FakeSession();
      sessions.push(session);
      opened.onSession?.(session);
      return session;
    },
    metrics,
  );
  return { sockets, sessions, opened, metrics };
};

const GUEST = ['192.168.122.17', 3389] as const;

const PATH = '/var/lib/libvirt/qemu/domain-1-vm/vnc.sock';

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-03-04T05:06:07.000Z') });
});

describe('SshConsoleSockets', () => {
  it('closes the session 60 s after the last channel closed, and not before', async () => {
    const { sockets, sessions, metrics } = setup();
    const one = await sockets.open(PATH);
    const two = await sockets.open(PATH);

    one.destroy();
    await vi.advanceTimersByTimeAsync(CONSOLE_SSH_IDLE_MS * 2);
    expect(sessions[0].closeCalls).toBe(0);

    two.destroy();
    await vi.advanceTimersByTimeAsync(0);
    expect(sockets.status().sshSession).toBe('idle');
    await vi.advanceTimersByTimeAsync(CONSOLE_SSH_IDLE_MS - 1);
    expect(sessions[0].closeCalls).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(sessions[0].closeCalls).toBe(1);
    expect(metrics.consoleSshSession).toHaveBeenLastCalledWith('h', false);
  });

  it('does not idle out while a channel is still opening', async () => {
    const { sockets, sessions } = setup();
    (await sockets.open(PATH)).destroy();
    await vi.advanceTimersByTimeAsync(CONSOLE_SSH_IDLE_MS - 1);
    const slow = sockets.open(PATH);
    await vi.advanceTimersByTimeAsync(5);
    await slow;
    expect(sessions[0].closeCalls).toBe(0);
  });

  describe('a host that refuses the channel', () => {
    it.each([1, 3])(
      'is Denied with console_forwarding_refused for SSH reason %i, recorded with its time',
      async (reason) => {
        const { sockets, sessions, metrics } = setup();
        (await sockets.open(PATH)).destroy();
        sessions[0].script.push(refuse(reason));

        const failure = await sockets
          .open(PATH)
          .catch((error: unknown) => error);

        expect(failure).toBeInstanceOf(LibvirtAdapterError);
        expect(failure).toMatchObject({
          kind: 'Denied',
          reason: 'console_forwarding_refused',
        });
        expect((failure as Error).message).not.toMatch(/ssh|reason code/i);
        expect(sockets.status().lastFailure).toEqual({
          reason: 'console_forwarding_refused',
          at: new Date('2026-03-04T05:06:07.000Z'),
        });
        expect(metrics.consoleSshChannel).toHaveBeenLastCalledWith(
          'h',
          'refused',
        );
      },
    );

    it('keeps the session for the other channels', async () => {
      const { sockets, sessions } = setup();
      const alive = await sockets.open(PATH);
      sessions[0].script.push(refuse(1));
      await expect(sockets.open('/x')).rejects.toBeDefined();
      expect(sessions[0].closeCalls).toBe(0);
      expect(alive.destroyed).toBe(false);
    });
  });

  describe('a refusal that looks like a socket that cannot be connected (SSH reason 2, as OpenSSH answers both)', () => {
    it('is a forwarding refusal when no libvirt socket can be reached through the session either', async () => {
      const { sockets, sessions } = setup();
      (await sockets.open(PATH)).destroy();
      sessions[0].refuseAll = 2;

      await expect(sockets.open(PATH)).rejects.toMatchObject({
        kind: 'Denied',
        reason: 'console_forwarding_refused',
      });
      expect(sockets.status().lastFailure).toEqual({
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

    it('opens the next libvirt socket when the first one is not there', async () => {
      const { sockets, sessions } = setup();
      (await sockets.open(PATH)).destroy();
      sessions[0].script.push(refuse(2), refuse(2));

      await expect(sockets.open(PATH)).rejects.toMatchObject({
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
    const { sockets, sessions } = setup();
    (await sockets.open(PATH)).destroy();
    sessions[0].script.push(refuse(4));
    await expect(sockets.open(PATH)).rejects.toMatchObject({
      kind: 'ConnectionLost',
    });
    expect(sockets.status().lastFailure).toBeNull();
    expect(sessions[0].paths.at(-1)).toBe(PATH);
  });

  it('replaces a session that died under the caller', async () => {
    const { sockets, sessions } = setup();
    (await sockets.open(PATH)).destroy();
    sessions[0].script.push(closedUnderUs);

    const stream = await sockets.open(PATH);

    expect(sessions).toHaveLength(2);
    expect(sessions[1].paths).toEqual([PATH]);
    stream.destroy();
  });

  it('gives up with ConnectionLost when the replacement dies too', async () => {
    const { sockets, sessions, opened } = setup();
    (await sockets.open(PATH)).destroy();
    sessions[0].script.push(closedUnderUs);
    opened.onSession = (session) => session.script.push(closedUnderUs);

    await expect(sockets.open(PATH)).rejects.toMatchObject({
      kind: 'ConnectionLost',
    });
    expect(sessions).toHaveLength(2);
  });

  it('rejects with the abort reason while the session opens and keeps the session for the others', async () => {
    const { sockets, opened, sessions } = setup();
    let release!: () => void;
    opened.gate = new Promise<void>((resolve) => (release = resolve));
    const controller = new AbortController();
    const aborted = sockets.open(PATH, controller.signal);
    const patient = sockets.open(PATH);
    const reason = new Error('left');
    controller.abort(reason);
    await expect(aborted).rejects.toBe(reason);

    release();
    (await patient).destroy();
    expect(opened.count).toBe(1);
    expect(sessions).toHaveLength(1);
  });

  it('closes the session and its channels when the host stops, and forgets its failure', async () => {
    const { sockets, sessions } = setup();
    const channel = await sockets.open(PATH);
    void sockets.close();
    await vi.advanceTimersByTimeAsync(0);

    expect(sessions[0].closeCalls).toBe(1);
    expect(channel.destroyed).toBe(true);
    expect(sockets.status()).toEqual({
      lastFailure: null,
      sshSession: 'idle',
    });
  });

  it('closes a session that finished opening after its host stopped, and rejects the waiters', async () => {
    const { sockets, opened, sessions } = setup();
    let release!: () => void;
    opened.gate = new Promise<void>((resolve) => (release = resolve));
    const first = sockets.open(PATH);
    const second = sockets.open(PATH);
    const results = Promise.allSettled([first, second]);
    void sockets.close();
    await vi.advanceTimersByTimeAsync(0);

    release();
    const settled = await results;

    expect(settled.map(({ status }) => status)).toEqual([
      'rejected',
      'rejected',
    ]);
    expect(sessions).toHaveLength(1);
    expect(sessions[0].closeCalls).toBe(1);
    expect(sockets.status().sshSession).toBe('idle');
  });

  describe('a port of a guest', () => {
    const refuseTcp = (reason: number) => () =>
      Promise.reject(new SshChannelRefusedError(reason));

    it('is unreachable when the guest does not accept the connection, and VNC stays possible', async () => {
      const { sockets, sessions } = setup();
      (await sockets.open(PATH)).destroy();
      sessions[0].tcpScript.push(refuseTcp(2));

      await expect(sockets.openGuest(...GUEST)).rejects.toMatchObject({
        kind: 'ConnectionLost',
        reason: 'guest_unreachable',
      });
      expect(sockets.status().lastFailure).toBeNull();
      // No libvirt socket is probed: SSH names this reason for a guest only.
      expect(sessions[0].paths).toEqual([PATH]);
      (await sockets.open(PATH)).destroy();
      expect(sessions).toHaveLength(1);
    });

    it.each([1, 3])(
      'is Denied for SSH reason %i, which does not count as refused VNC',
      async (reason) => {
        const { sockets, sessions, metrics } = setup();
        (await sockets.open(PATH)).destroy();
        sessions[0].tcpScript.push(refuseTcp(reason));

        await expect(sockets.openGuest(...GUEST)).rejects.toMatchObject({
          kind: 'Denied',
          reason: 'console_forwarding_refused',
        });
        expect(sockets.status().lastFailure).toBeNull();
        expect(metrics.consoleSshChannel).toHaveBeenLastCalledWith(
          'h',
          'refused',
        );
      },
    );

    it('gives up after five seconds', async () => {
      const { sockets, sessions } = setup();
      (await sockets.open(PATH)).destroy();
      sessions[0].tcpScript.push(() => new Promise(() => undefined));
      const outcome = expect(sockets.openGuest(...GUEST)).rejects.toMatchObject(
        { kind: 'ConnectionLost', reason: 'guest_unreachable' },
      );
      await vi.advanceTimersByTimeAsync(GUEST_CONNECT_DEADLINE_MS);
      await outcome;
      expect(sockets.status().lastFailure).toBeNull();
    });

    it('rejects with the reason of the caller’s abort', async () => {
      const { sockets, sessions } = setup();
      (await sockets.open(PATH)).destroy();
      sessions[0].tcpScript.push(() => new Promise(() => undefined));
      const controller = new AbortController();
      const reason = new Error('left');
      const outcome = expect(
        sockets.openGuest(...GUEST, controller.signal),
      ).rejects.toBe(reason);
      await vi.advanceTimersByTimeAsync(0);
      controller.abort(reason);
      await outcome;
    });
  });
});
