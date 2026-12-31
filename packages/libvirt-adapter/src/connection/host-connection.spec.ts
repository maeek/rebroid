import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ErrorNumber, type LibvirtClient } from '@rebroid/libvirt-rpc';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type { HostState } from '../contracts/libvirt-host';
import {
  asClient,
  deferred,
  FakeLibvirtClient,
  FakeTransport,
  libvirtError,
  supportedHostFacts,
} from '../testing/fake-libvirt';
import type { HostCallOptions } from './host-call';
import { HostConnectionHooks } from './host-connection-hooks';
import { LibvirtHostConnection } from './host-connection';
import { HostConnectError, safeReason } from './host-reasons';
import { noHostMetrics, type HostMetricsSink } from './host-metrics';

const setup = (
  overrides: { transport?: FakeTransport; metrics?: HostMetricsSink } = {},
) => {
  const transport = overrides.transport ?? new FakeTransport();
  const hooks = new HostConnectionHooks();
  const connection = new LibvirtHostConnection('local', {
    transport,
    hooks,
    metrics: overrides.metrics ?? noHostMetrics,
    // No jitter, so the delays are exactly the backoff steps.
    random: () => 0.5,
  });
  const states: HostState[] = [];
  connection.subscribe((state) => states.push(state));
  return { transport, hooks, connection, states };
};

const settle = async (ms = 0) => {
  await vi.advanceTimersByTimeAsync(ms);
};

const stateNames = (states: HostState[]) => states.map(({ state }) => state);

const reasonOf = (state: HostState) =>
  state.state === 'disabled' || state.state === 'connected'
    ? undefined
    : state.reason;

const read = { procedure: 'testCall', lane: 'read' } as const;
/** A change of the machine `subject`. */
const change = (subject: string | number) =>
  ({ procedure: 'slowCall', lane: 'change', subject: `${subject}` }) as const;

beforeEach(() => {
  vi.useFakeTimers();
});

describe('connecting', () => {
  it('reads host details, connects and opens the event connection and the call pool', async () => {
    const { connection, transport, states } = setup();
    connection.start();
    await settle();

    expect(stateNames(states)).toEqual(['connecting', 'connected']);
    expect(connection.state).toMatchObject({
      state: 'connected',
      info: {
        hostname: 'kvm-host',
        libvirtVersion: '10.2.0',
        qemuVersion: '8.2.0',
        kvm: true,
      },
    });
    // One event connection plus two for reads; the other lanes open on use.
    expect(transport.opened).toHaveLength(3);
    expect(transport.optionsSeen[0]).toMatchObject({ uri: 'qemu:///fake' });
    await connection.stop();
  });

  it('reports a host without KVM as connected without it', async () => {
    const { connection, transport } = setup();
    transport.facts = {
      ...supportedHostFacts(),
      capabilities: '<capabilities></capabilities>',
    };
    connection.start();
    await settle();
    expect(connection.state).toMatchObject({
      state: 'connected',
      info: { kvm: false },
    });
    await connection.stop();
  });

  it.each([
    ['libvirt 7.9', { libVersion: 7_009_000 }, 'libvirt 7.9.0 is older'],
    ['QEMU 6.1', { hypervisorVersion: 6_001_000 }, 'QEMU 6.1.0 is older'],
  ])(
    'puts a host with %s into unsupported and closes it',
    async (_name, facts, text) => {
      const { connection, transport } = setup();
      transport.facts = { ...supportedHostFacts(), ...facts };
      connection.start();
      await settle();

      expect(connection.state).toMatchObject({
        state: 'unsupported',
        reason: { code: 'version-unsupported' },
      });
      expect(
        (connection.state as { reason: { message: string } }).reason.message,
      ).toContain(text);
      expect(transport.live).toHaveLength(0);
      await expect(
        connection.call(read, async () => 'unused'),
      ).rejects.toMatchObject({ kind: 'HostUnavailable' });
      await connection.stop();
    },
  );

  it('accepts a host exactly at the minimum versions', async () => {
    const { connection, transport } = setup();
    transport.facts = {
      ...supportedHostFacts(),
      libVersion: 8_000_000,
      hypervisorVersion: 6_002_000,
    };
    connection.start();
    await settle();
    expect(connection.state.state).toBe('connected');
    await connection.stop();
  });

  it('retries an unsupported host later and connects once it is upgraded', async () => {
    const { connection, transport } = setup();
    transport.facts = { ...supportedHostFacts(), libVersion: 7_000_000 };
    connection.start();
    await settle();
    expect(connection.state.state).toBe('unsupported');

    transport.facts = supportedHostFacts();
    await settle(1_000);
    expect(connection.state.state).toBe('connected');
    await connection.stop();
  });

  it('runs hooks on every connect: subscribe before connected, connected after, in that order', async () => {
    const { connection, hooks, transport } = setup();
    const order: string[] = [];
    hooks.add({
      subscribe: async (session) => {
        order.push(`subscribe:${connection.state.state}`);
        expect(session.hostId).toBe('local');
        expect(session.signal.aborted).toBe(false);
      },
      connected: () => {
        order.push(`connected:${connection.state.state}`);
      },
      disconnected: (_hostId, cause) => {
        order.push(`disconnected:${cause}`);
      },
    });
    connection.start();
    await settle();
    expect(order).toEqual(['subscribe:connecting', 'connected:connected']);

    transport.opened[0].drop();
    await settle(1_000);
    expect(order).toEqual([
      'subscribe:connecting',
      'connected:connected',
      'disconnected:lost',
      'subscribe:unreachable',
      'connected:connected',
    ]);

    await connection.stop();
    expect(order.at(-1)).toBe('disconnected:closed');
  });

  it('aborts the session signal of the hook when the event connection ends', async () => {
    const { connection, hooks, transport } = setup();
    const signals: AbortSignal[] = [];
    hooks.add({ subscribe: async ({ signal }) => void signals.push(signal) });
    connection.start();
    await settle();
    expect(signals[0].aborted).toBe(false);
    transport.opened[0].drop();
    await settle();
    expect(signals[0].aborted).toBe(true);
    await connection.stop();
  });

  it('fails the attempt and backs off when a hook cannot subscribe', async () => {
    const { connection, hooks, transport } = setup();
    let attempts = 0;
    hooks.add({
      subscribe: async () => {
        attempts += 1;
        if (attempts === 1) throw new Error('subscription refused');
      },
    });
    connection.start();
    await settle();
    expect(connection.state).toMatchObject({ state: 'unreachable' });
    expect(transport.opened[0].isClosed).toBe(true);

    await settle(1_000);
    expect(connection.state.state).toBe('connected');
    await connection.stop();
  });
});

describe('reconnecting', () => {
  it('reconnects with exponential backoff from 1 s to 30 s', async () => {
    const { connection, transport, states } = setup();
    const refused = Object.assign(new Error('refused'), {
      code: 'ECONNREFUSED',
    });
    transport.enqueueFailure(refused, 8);
    connection.start();
    await settle(200_000);

    const gaps = transport.openTimes
      .slice(1, 9)
      .map((time, index) => time - transport.openTimes[index]);
    expect(gaps).toEqual([
      1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000, 30_000,
    ]);
    expect(connection.state.state).toBe('connected');
    // The failed state stays while the retries run: no flapping through connecting.
    expect(stateNames(states)).toEqual([
      'connecting',
      'unreachable',
      'connected',
    ]);
    await connection.stop();
  });

  it('attempts at once on request, without waiting out the backoff, and starts the backoff over', async () => {
    const { connection, transport } = setup();
    transport.enqueueFailure(
      Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }),
      3,
    );
    connection.start();
    await settle(0);
    expect(connection.state.state).toBe('unreachable');
    expect(transport.openTimes).toHaveLength(1);

    await connection.reconnectNow();
    expect(transport.openTimes).toHaveLength(2);
    expect(connection.state.state).toBe('unreachable');
    await connection.reconnectNow();
    expect(transport.openTimes).toHaveLength(3);

    await settle(1_000);
    expect(connection.state.state).toBe('connected');
    await connection.stop();
  });

  it('ignores a request to reconnect while it is connected or stopped', async () => {
    const { connection, transport } = setup();
    await connection.reconnectNow();
    expect(transport.openTimes).toHaveLength(0);

    connection.start();
    await settle(0);
    const { length } = transport.openTimes;
    await connection.reconnectNow();
    expect(transport.openTimes).toHaveLength(length);

    await connection.stop();
  });

  it('keeps the time the problem began while it continues', async () => {
    const { connection, transport } = setup();
    transport.enqueueFailure(
      Object.assign(new Error('missing'), { code: 'ENOENT' }),
      3,
    );
    connection.start();
    await settle();
    const first = connection.state;
    expect(reasonOf(first)?.code).toBe('socket-missing');
    await settle(3_000);
    expect(connection.state).toBe(first);
    await connection.stop();
  });

  it.each([
    ['ENOENT', 'socket-missing'],
    ['EACCES', 'permission-denied'],
    ['ECONNREFUSED', 'connection-refused'],
    ['ETIMEDOUT', 'connect-timeout'],
  ])(
    'maps %s to the safe reason %s without leaking the raw message',
    async (code, reason) => {
      const { connection, transport } = setup();
      transport.enqueueFailure(
        Object.assign(new Error('connect /secret/path/libvirt-sock failed'), {
          code,
        }),
      );
      connection.start();
      await settle();
      expect(reasonOf(connection.state)?.code).toBe(reason);
      expect(reasonOf(connection.state)?.message).not.toContain('/secret');
      await connection.stop();
    },
  );

  it('lets a transport decide the state', async () => {
    const { connection, transport } = setup();
    transport.enqueueFailure(
      new HostConnectError('unsupported', safeReason('version-unsupported')),
    );
    connection.start();
    await settle();
    expect(connection.state).toMatchObject({
      state: 'unsupported',
      reason: { code: 'version-unsupported' },
    });
    await connection.stop();
  });

  it('goes unreachable when the event connection drops and reconnects by itself', async () => {
    const { connection, transport, states } = setup();
    connection.start();
    await settle();
    transport.opened[0].drop('keepalive-timeout');
    await settle();

    expect(connection.state).toMatchObject({
      state: 'unreachable',
      reason: { code: 'connection-lost' },
    });
    // The old lane connections went with it.
    expect(
      transport.opened.slice(0, 3).every((client) => client.isClosed),
    ).toBe(true);
    await settle(1_000);
    expect(connection.state.state).toBe('connected');
    expect(stateNames(states)).toEqual([
      'connecting',
      'connected',
      'unreachable',
      'connected',
    ]);
    expect(transport.live).toHaveLength(3);
    await connection.stop();
  });

  it('lets a call already running finish when the event connection drops, and refuses new calls', async () => {
    const { connection, transport } = setup();
    connection.start();
    await settle();
    const gate = deferred();
    const running = connection
      .call(change('a'), async (client) => {
        // Like a real RPC: it fails when its own connection closes.
        await Promise.race([
          gate.promise,
          client.closed.then((error) => Promise.reject(error)),
        ]);
        return 'started';
      })
      .then(
        (value) => value,
        (error: unknown) => error,
      );
    await settle();

    transport.opened[0].drop('keepalive-timeout');
    await settle();
    expect(connection.state.state).toBe('unreachable');
    await expect(connection.call(read, async () => 1)).rejects.toMatchObject({
      kind: 'HostUnavailable',
    });

    gate.resolve();
    expect(await running).toBe('started');
    await settle();
    expect(transport.opened.slice(0, 3).some((c) => c.isClosed)).toBe(true);
    await connection.stop();
  });

  it('starts the backoff over after a connection that stayed up, not after a flapping one', async () => {
    const { connection, transport } = setup();
    connection.start();
    await settle();
    // Drops right away: the next delay keeps growing.
    transport.opened[0].drop();
    await settle(1_000);
    const flapping = transport.live[0];
    flapping.drop();
    const before = transport.openTimes.length;
    await settle(1_999);
    expect(transport.openTimes).toHaveLength(before);
    await settle(1);
    expect(transport.openTimes.length).toBeGreaterThan(before);

    // A connection that lasted 30 s: the next delay is back to 1 s.
    await settle(30_000);
    transport.live[0].drop();
    const afterStable = transport.openTimes.length;
    await settle(1_000);
    expect(transport.openTimes.length).toBeGreaterThan(afterStable);
    await connection.stop();
  });

  it('gives up an attempt after the 10 s connect deadline and closes a client that arrives late', async () => {
    const { connection, transport } = setup();
    const late = deferred<FakeLibvirtClient>();
    transport.enqueue(() => late.promise);
    connection.start();
    await settle(9_999);
    expect(connection.state.state).toBe('connecting');
    await settle(1);
    expect(connection.state).toMatchObject({
      state: 'unreachable',
      reason: { code: 'connect-timeout' },
    });
    expect(transport.signals[0].aborted).toBe(true);

    const lateClient = new FakeLibvirtClient();
    late.resolve(lateClient);
    await settle();
    expect(lateClient.closeSpy).toHaveBeenCalled();
    await connection.stop();
  });
});

describe('disabling', () => {
  it('stops a connect that is still in progress and discards its client', async () => {
    const { connection, transport, states } = setup();
    const pending = deferred<FakeLibvirtClient>();
    transport.enqueue(() => pending.promise);
    connection.start();
    await settle(100);
    expect(connection.state.state).toBe('connecting');

    const stopped = connection.stop();
    expect(connection.state).toEqual({ state: 'disabled' });
    await stopped;

    const lateClient = new FakeLibvirtClient();
    pending.resolve(lateClient);
    await settle(60_000);
    expect(lateClient.closeSpy).toHaveBeenCalled();
    expect(connection.state).toEqual({ state: 'disabled' });
    expect(stateNames(states)).toEqual(['connecting', 'disabled']);
    // No retry after the stop.
    expect(transport.opened).toHaveLength(1);
  });

  it('closes every connection and refuses calls once stopped', async () => {
    const { connection, transport } = setup();
    connection.start();
    await settle();
    expect(transport.live).toHaveLength(3);

    await connection.stop();
    expect(connection.state).toEqual({ state: 'disabled' });
    expect(transport.live).toHaveLength(0);
    await expect(
      connection.call(read, async () => 'unused'),
    ).rejects.toMatchObject({ kind: 'HostUnavailable' });
  });

  it('ends the session for its hooks before it is disabled', async () => {
    const { connection, hooks } = setup();
    const order: string[] = [];
    const signals: AbortSignal[] = [];
    hooks.add({
      subscribe: async ({ signal }) => void signals.push(signal),
      disconnected: () => void order.push(`disconnected:${signals[0].aborted}`),
    });
    connection.start();
    await settle();
    connection.subscribe(({ state }) => order.push(state));

    await connection.stop();
    expect(order).toEqual(['disconnected:true', 'disabled']);
  });

  it('can start again after a stop', async () => {
    const { connection } = setup();
    connection.start();
    await settle();
    await connection.stop();
    connection.start();
    await settle();
    expect(connection.state.state).toBe('connected');
    await connection.stop();
  });
});

describe('calls', () => {
  it('runs a call on its lane and returns its value', async () => {
    const { connection, transport } = setup();
    connection.start();
    await settle();
    const seen: unknown[] = [];
    await expect(
      connection.call(read, async (client) => {
        seen.push(client);
        return 42;
      }),
    ).resolves.toBe(42);
    // The call ran on a connection for reads, not on the event connection.
    expect(seen[0]).not.toBe(asClient(transport.opened[0]));
    await connection.stop();
  });

  it('runs a quick read on the event connection when asked for that lane', async () => {
    const { connection, transport } = setup();
    connection.start();
    await settle();
    const seen: unknown[] = [];
    await connection.call({ ...read, lane: 'events' }, async (client) => {
      seen.push(client);
    });
    expect(seen[0]).toBe(asClient(transport.opened[0]));
    await connection.stop();
  });

  it('gives changes and reads connections of their own', async () => {
    const { connection } = setup();
    connection.start();
    await settle();
    const gate = deferred();
    const hold = (options: HostCallOptions, clients: unknown[]) =>
      connection.call({ ...options, deadlineMs: 600_000 }, async (client) => {
        clients.push(client);
        await gate.promise;
      });
    const changing: unknown[] = [];
    const changes = Array.from({ length: 7 }, (_, machine) =>
      hold(change(machine), changing),
    );
    await settle();
    const reading: unknown[] = [];
    const reads = Array.from({ length: 65 }, () => hold(read, reading));
    await settle();

    // 2 connections with 3 changes each, and 2 with 32 reads each.
    expect(changing).toHaveLength(6);
    expect(new Set(changing).size).toBe(2);
    expect(reading).toHaveLength(64);
    expect(new Set([...changing, ...reading]).size).toBe(4);

    gate.resolve();
    await Promise.all([...changes, ...reads]);
    await connection.stop();
  });

  it('times out a hung call at the read deadline', async () => {
    const { connection } = setup();
    connection.start();
    await settle();
    const hung = deferred();
    const signals: AbortSignal[] = [];
    const outcome = connection
      .call(read, (_client, signal) => {
        signals.push(signal);
        return hung.promise;
      })
      .then(
        () => 'resolved',
        (error: unknown) => error,
      );
    await settle(10_000);
    expect(await outcome).toMatchObject({ kind: 'Timeout' });
    expect(signals[0].aborted).toBe(true);
    hung.resolve();
    await connection.stop();
  });

  it('gives changes 30 s', async () => {
    const { connection } = setup();
    connection.start();
    await settle();
    const hung = deferred();
    const outcome = connection
      .call(change('a'), () => hung.promise)
      .then(
        () => 'resolved',
        (error: unknown) => error,
      );
    await settle(29_999);
    let early = true;
    void outcome.then(() => (early = false));
    await settle();
    expect(early).toBe(true);
    await settle(1);
    expect(await outcome).toMatchObject({ kind: 'Timeout' });
    hung.resolve();
    await connection.stop();
  });

  it('maps libvirt errors to the safe kinds and keeps raw detail out of the message', async () => {
    const { connection } = setup();
    connection.start();
    await settle();
    const fail = (error: unknown) =>
      connection
        .call(read, () => Promise.reject(error))
        .catch((caught: unknown) => caught as LibvirtAdapterError);
    const missing = await fail(
      libvirtError(ErrorNumber.ERR_NO_DOMAIN, 'Domain not found: secret-vm'),
    );
    expect(missing).toBeInstanceOf(LibvirtAdapterError);
    expect(missing.kind).toBe('NotFound');
    expect(missing.message).not.toContain('secret-vm');
    expect(
      (await fail(libvirtError(ErrorNumber.ERR_OPERATION_INVALID))).kind,
    ).toBe('InvalidState');
    await connection.stop();
  });

  it('fails calls with ConnectionLost when their connection drops mid-call', async () => {
    const { connection, transport } = setup();
    connection.start();
    await settle();
    const outcome = connection
      .call(read, async (client) => {
        const owner = transport.opened.find(
          (candidate) => asClient(candidate) === client,
        );
        setTimeout(() => owner?.drop(), 10);
        throw await owner?.closed;
      })
      .then(
        () => 'resolved',
        (error: unknown) => error,
      );
    await settle(10);
    expect(await outcome).toMatchObject({ kind: 'ConnectionLost' });
    await connection.stop();
  });

  it('reopens a call connection that dropped when the load needs it', async () => {
    const { connection, transport } = setup();
    connection.start();
    await settle();
    // Drop one connection for reads; the event connection stays up.
    transport.opened[1].drop();
    await settle();
    expect(connection.state.state).toBe('connected');

    const gate = deferred();
    const running = Array.from({ length: 2 }, () =>
      connection.call(read, () => gate.promise),
    );
    await settle();
    // Two calls use the least busy connection each, so the dropped one reopened.
    expect(transport.opened).toHaveLength(4);
    gate.resolve();
    await Promise.all(running);
    await connection.stop();
  });
});

describe('dedicated connections', () => {
  it('opens two at once; a third waits for one to close, and can leave', async () => {
    const { connection, transport } = setup();
    connection.start();
    await settle();
    const first = await connection.openDedicatedClient();
    await connection.openDedicatedClient();
    const leave = new AbortController();
    const reason = new Error('left');
    const leaving = connection
      .openDedicatedClient(leave.signal)
      .catch((error: unknown) => error);
    let third: LibvirtClient | null = null;
    void connection.openDedicatedClient().then((client) => (third = client));
    await settle();
    expect(transport.opened).toHaveLength(5);

    leave.abort(reason);
    expect(await leaving).toBe(reason);
    await first.close();
    await settle();
    expect(transport.opened).toHaveLength(6);
    expect(third).toBe(asClient(transport.opened[5]));
    await connection.stop();
  });

  it('is refused while the host is not connected', async () => {
    const { connection } = setup();
    await expect(connection.openDedicatedClient()).rejects.toMatchObject({
      kind: 'HostUnavailable',
    });
  });
});

describe('metrics', () => {
  it('reports state, lane use and call outcomes', async () => {
    const metrics = {
      hostState: vi.fn(),
      pool: vi.fn(),
      forget: vi.fn(),
      call: vi.fn(),
    };
    const { connection } = setup({ metrics });
    connection.start();
    await settle();
    expect(metrics.hostState.mock.calls.map(([, state]) => state)).toEqual([
      'disabled',
      'connecting',
      'connected',
    ]);

    await connection.call({ procedure: 'okCall', lane: 'read' }, async () => 1);
    await connection
      .call({ procedure: 'badCall', lane: 'read' }, () =>
        Promise.reject(libvirtError(ErrorNumber.ERR_NO_DOMAIN)),
      )
      .catch(() => undefined);
    expect(metrics.call).toHaveBeenCalledWith(
      'local',
      'okCall',
      'ok',
      expect.any(Number),
    );
    expect(metrics.call).toHaveBeenCalledWith(
      'local',
      'badCall',
      'NotFound',
      expect.any(Number),
    );
    expect(metrics.pool).toHaveBeenCalledWith(
      'local',
      {
        inFlight: 1,
        queued: 0,
      },
      'read',
    );
    expect(metrics.pool).toHaveBeenLastCalledWith(
      'local',
      {
        inFlight: 0,
        queued: 0,
      },
      'read',
    );
    await connection.stop();
  });
});
