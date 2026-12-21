import { Logger } from '@nestjs/common';
import { ErrorNumber } from '@rebroid/libvirt-rpc';
import type { SshSession } from '@rebroid/libvirt-rpc/ssh';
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
import { HostConnectionHooks } from './host-connection-hooks';
import {
  LibvirtHostConnection,
  type HostConnectionConfig,
} from './host-connection';
import { HostConnectError, safeReason } from './host-reasons';
import { noHostMetrics, type HostMetricsSink } from './libvirt-metrics';

const hostConfig: HostConnectionConfig = {
  id: 'local',
  name: 'This host',
  kind: 'local',
  poolSize: 3,
};

const setup = (
  overrides: { transport?: FakeTransport; metrics?: HostMetricsSink } = {},
) => {
  const transport = overrides.transport ?? new FakeTransport();
  const hooks = new HostConnectionHooks();
  const connection = new LibvirtHostConnection(hostConfig, {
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
  await jest.advanceTimersByTimeAsync(ms);
};

const stateNames = (states: HostState[]) => states.map(({ state }) => state);

const reasonOf = (state: HostState) =>
  state.state === 'disabled' || state.state === 'connected'
    ? undefined
    : state.reason;

const read = { procedure: 'testCall', kind: 'read' } as const;
const slow = { procedure: 'slowCall', kind: 'lifecycle' } as const;

beforeEach(() => {
  Logger.overrideLogger(false);
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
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
    // One event connection plus three call connections.
    expect(transport.opened).toHaveLength(4);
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

  it('attempts at once on request, without waiting out the backoff, and returns the outcome', async () => {
    const { connection, transport } = setup();
    const refused = Object.assign(new Error('refused'), {
      code: 'ECONNREFUSED',
    });
    transport.enqueueFailure(refused, 3);
    connection.start();
    await settle(0);
    expect(connection.state.state).toBe('unreachable');
    expect(transport.openTimes).toHaveLength(1);

    // The second attempt would wait 1 s; a second failure moves the next wait to 2 s.
    const second = connection.reconnectNow();
    await settle(0);
    expect(transport.openTimes).toHaveLength(2);
    expect((await second).state).toBe('unreachable');

    transport.enqueue(() => Promise.resolve(new FakeLibvirtClient()));
    // The next wait started over at 1 s, and the fourth attempt connects.
    const third = connection.reconnectNow();
    await settle(0);
    expect(transport.openTimes).toHaveLength(3);
    expect(await third).toMatchObject({ state: 'unreachable' });
    await settle(1_000);
    expect(connection.state.state).toBe('connected');
    await connection.stop();
  });

  it('asks the transport to forget its waits and ignores a request while connected or stopped', async () => {
    const { connection, transport } = setup();
    const retryNow = jest.fn();
    transport.retryNow = retryNow;
    expect((await connection.reconnectNow()).state).toBe('disabled');
    expect(retryNow).not.toHaveBeenCalled();

    connection.start();
    await settle(0);
    expect(connection.state.state).toBe('connected');
    await connection.reconnectNow();
    expect(retryNow).not.toHaveBeenCalled();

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

  it('lets a transport decide the state, such as host-key-changed', async () => {
    const { connection, transport } = setup();
    transport.enqueueFailure(
      new HostConnectError('host-key-changed', safeReason('host-key-changed')),
    );
    connection.start();
    await settle();
    expect(connection.state).toMatchObject({
      state: 'host-key-changed',
      reason: { code: 'host-key-changed' },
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
    // The old pool connections went with it.
    expect(
      transport.opened.slice(0, 4).every((client) => client.isClosed),
    ).toBe(true);
    await settle(1_000);
    expect(connection.state.state).toBe('connected');
    expect(stateNames(states)).toEqual([
      'connecting',
      'connected',
      'unreachable',
      'connected',
    ]);
    expect(transport.live).toHaveLength(4);
    await connection.stop();
  });

  it('lets a call already running on the pool finish when the event connection drops, and refuses new calls', async () => {
    const { connection, transport } = setup();
    connection.start();
    await settle();
    const gate = deferred();
    const running = connection
      .call({ procedure: 'start', kind: 'lifecycle' }, async (client) => {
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
    expect(transport.opened.slice(0, 4).some((c) => c.isClosed)).toBe(true);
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
    expect(transport.live).toHaveLength(4);

    await connection.stop();
    expect(connection.state).toEqual({ state: 'disabled' });
    expect(transport.live).toHaveLength(0);
    await expect(
      connection.call(read, async () => 'unused'),
    ).rejects.toMatchObject({ kind: 'HostUnavailable' });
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
  it('runs a call on a pool connection and returns its value', async () => {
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
    // The call ran on one of the pool connections, not on the event connection.
    expect(seen[0]).not.toBe(asClient(transport.opened[0]));
    await connection.stop();
  });

  it('runs a quick read on the event connection when asked for that lane', async () => {
    const { connection, transport } = setup();
    connection.start();
    await settle();
    const seen: unknown[] = [];
    await connection.call({ ...read, lane: 'event' }, async (client) => {
      seen.push(client);
    });
    expect(seen[0]).toBe(asClient(transport.opened[0]));
    await connection.stop();
  });

  it('spreads slow calls over the least busy connections and holds at 4 in flight each', async () => {
    const { connection, transport } = setup();
    connection.start();
    await settle();
    const clients: unknown[] = [];
    const gates = Array.from({ length: 13 }, () => deferred());
    const results = gates.map((gate) =>
      connection.call({ ...slow, deadlineMs: 600_000 }, async (client) => {
        clients.push(client);
        await gate.promise;
        return clients.indexOf(client);
      }),
    );
    await settle();

    // 12 run (3 connections x 4), the 13th waits.
    expect(clients).toHaveLength(12);
    const perClient = new Map<unknown, number>();
    for (const client of clients) {
      perClient.set(client, (perClient.get(client) ?? 0) + 1);
    }
    expect([...perClient.values()]).toEqual([4, 4, 4]);
    // The first three calls went to three different connections.
    expect(new Set(clients.slice(0, 3)).size).toBe(3);
    expect(transport.opened).toHaveLength(4);

    gates[0].resolve();
    await settle();
    expect(clients).toHaveLength(13);
    gates.forEach((gate) => gate.resolve());
    await Promise.all(results);
    await connection.stop();
  });

  it('counts queue time against the deadline', async () => {
    const { connection } = setup();
    connection.start();
    await settle();
    const hold = deferred();
    // Fill all 12 slots with calls that never finish within the test.
    const busy = Array.from({ length: 12 }, () =>
      connection
        .call({ ...slow, deadlineMs: 600_000 }, () => hold.promise)
        .catch(() => undefined),
    );
    await settle();

    const queued = connection.call(
      { ...slow, deadlineMs: 10_000 },
      async () => 'late',
    );
    const outcome = queued.then(
      () => 'resolved',
      (error: unknown) => error,
    );
    await settle(9_999);
    let early = true;
    void outcome.then(() => (early = false));
    await settle();
    expect(early).toBe(true);
    await settle(1);
    expect(await outcome).toMatchObject({ kind: 'Timeout' });

    hold.resolve();
    await Promise.all(busy);
    await connection.stop();
  });

  it('removes an aborted call from the queue and rethrows the caller abort reason', async () => {
    const { connection } = setup();
    connection.start();
    await settle();
    const hold = deferred();
    const busy = Array.from({ length: 12 }, () =>
      connection.call({ ...slow, deadlineMs: 600_000 }, () => hold.promise),
    );
    await settle();

    const controller = new AbortController();
    let ran = false;
    const queued = connection.call(
      { ...slow, signal: controller.signal },
      async () => {
        ran = true;
      },
    );
    const outcome = queued.then(
      () => 'resolved',
      (error: unknown) => error,
    );
    controller.abort(new DOMException('stopped', 'AbortError'));
    expect(await outcome).toMatchObject({ name: 'AbortError' });

    hold.resolve();
    await Promise.all(busy);
    await settle();
    expect(ran).toBe(false);
    await connection.stop();
  });

  it('runs reads 32 deep on each connection, past slow calls that fill theirs', async () => {
    const { connection } = setup();
    connection.start();
    await settle();
    const hold = deferred();
    const busy = Array.from({ length: 12 }, () =>
      connection.call({ ...slow, deadlineMs: 600_000 }, () => hold.promise),
    );
    await settle();

    const clients: unknown[] = [];
    const gate = deferred();
    const reads = Array.from({ length: 97 }, () =>
      connection.call({ ...read, deadlineMs: 600_000 }, async (client) => {
        clients.push(client);
        await gate.promise;
      }),
    );
    await settle();

    // 96 run (3 connections x 32) although every slow slot is taken; the 97th waits.
    expect(clients).toHaveLength(96);
    const perClient = new Map<unknown, number>();
    for (const client of clients) {
      perClient.set(client, (perClient.get(client) ?? 0) + 1);
    }
    expect([...perClient.values()]).toEqual([32, 32, 32]);

    gate.resolve();
    hold.resolve();
    await Promise.all([...reads, ...busy]);
    expect(clients).toHaveLength(97);
    await connection.stop();
  });

  it('times out a hung call at the read deadline and keeps its slot until it settles', async () => {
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

  it('gives lifecycle calls 30 s', async () => {
    const { connection } = setup();
    connection.start();
    await settle();
    const hung = deferred();
    const outcome = connection
      .call(
        { procedure: 'domainCreate', kind: 'lifecycle' },
        () => hung.promise,
      )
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
    // Drop one pool connection; the event connection stays up.
    transport.opened[1].drop();
    await settle();
    expect(connection.state.state).toBe('connected');

    const gate = deferred();
    const running = Array.from({ length: 3 }, () =>
      connection.call(read, () => gate.promise),
    );
    await settle();
    // Three concurrent calls use the least busy slot each, so the dropped one reopened.
    expect(transport.opened).toHaveLength(5);
    gate.resolve();
    await Promise.all(running);
    await connection.stop();
  });
});

describe('metrics', () => {
  it('reports state, pool use and call outcomes', async () => {
    const metrics = {
      hostState: jest.fn(),
      pool: jest.fn(),
      forget: jest.fn(),
      call: jest.fn(),
    };
    const { connection } = setup({ metrics });
    connection.start();
    await settle();
    expect(metrics.hostState.mock.calls.map(([, state]) => state)).toEqual([
      'disabled',
      'connecting',
      'connected',
    ]);

    await connection.call({ procedure: 'okCall', kind: 'read' }, async () => 1);
    await connection
      .call({ procedure: 'badCall', kind: 'read' }, () =>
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
    expect(metrics.pool).toHaveBeenCalledWith('local', {
      inFlight: 1,
      queued: 0,
    });
    expect(metrics.pool).toHaveBeenLastCalledWith('local', {
      inFlight: 0,
      queued: 0,
    });
    await connection.stop();
  });
});

describe('console SSH session', () => {
  const fakeSession = () =>
    ({
      openStreamLocal: jest.fn(),
      closed: new Promise<void>(() => undefined),
      close: jest.fn(async () => undefined),
    }) as unknown as SshSession;

  it('is Unsupported for a transport without sessions and HostUnavailable before the host connected', async () => {
    const plain = setup();
    plain.connection.start();
    await settle();
    await expect(plain.connection.openConsoleSession()).rejects.toMatchObject({
      kind: 'Unsupported',
    });
    await plain.connection.stop();

    const { connection, transport } = setup();
    transport.openSession = async () => fakeSession();
    await expect(connection.openConsoleSession()).rejects.toMatchObject({
      kind: 'HostUnavailable',
    });
  });

  it('hands the transport’s session to the caller', async () => {
    const { connection, transport } = setup();
    const session = fakeSession();
    transport.openSession = jest.fn(async () => session);
    connection.start();
    await settle();

    await expect(connection.openConsoleSession()).resolves.toBe(session);
    await connection.stop();
  });

  it('answers Timeout when the session does not open within the connect deadline, and closes a late one', async () => {
    const { connection, transport } = setup();
    const late = fakeSession();
    let finish!: (session: SshSession) => void;
    transport.openSession = () =>
      new Promise<SshSession>((resolve) => (finish = resolve));
    connection.start();
    await settle();

    const opening = connection.openConsoleSession();
    const outcome = expect(opening).rejects.toMatchObject({ kind: 'Timeout' });
    await settle(10_000);
    await outcome;
    finish(late);
    await settle();
    expect(late.close).toHaveBeenCalled();
    await connection.stop();
  });

  it('rejects with the abort reason of the caller', async () => {
    const { connection, transport } = setup();
    transport.openSession = () => new Promise<SshSession>(() => undefined);
    connection.start();
    await settle();
    const controller = new AbortController();
    const reason = new Error('left');

    const opening = connection.openConsoleSession(controller.signal);
    controller.abort(reason);

    await expect(opening).rejects.toBe(reason);
    await connection.stop();
  });

  it('is Denied when the key is refused and ConnectionLost for other failures', async () => {
    const { connection, transport } = setup();
    connection.start();
    await settle();
    transport.openSession = async () => {
      throw new LibvirtAdapterError('Denied');
    };
    await expect(connection.openConsoleSession()).rejects.toMatchObject({
      kind: 'Denied',
    });
    transport.openSession = async () => {
      throw new Error('boom');
    };
    await expect(connection.openConsoleSession()).rejects.toMatchObject({
      kind: 'ConnectionLost',
    });
    await connection.stop();
  });

  it('puts the host into host-key-changed when its key changed: the live connection ends and the reconnect reports it', async () => {
    const { connection, transport, states } = setup();
    connection.start();
    await settle();
    const changed = new HostConnectError(
      'host-key-changed',
      safeReason('host-key-changed'),
    );
    transport.openSession = async () => {
      throw changed;
    };
    // The reconnect finds the same changed key.
    transport.enqueueFailure(changed, 5);

    await expect(connection.openConsoleSession()).rejects.toMatchObject({
      kind: 'HostUnavailable',
    });
    await settle(5_000);

    expect(connection.state.state).toBe('host-key-changed');
    expect(stateNames(states)).toContain('host-key-changed');
    await connection.stop();
  });
});
