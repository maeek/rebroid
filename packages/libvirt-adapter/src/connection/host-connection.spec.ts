import { describe, it, expect, beforeEach, vi } from 'vitest';
import { type LibvirtClient } from '@rebroid/libvirt-rpc';
import type { HostState } from '../contracts/libvirt-host';
import {
  asClient,
  deferred,
  FakeLibvirtClient,
  FakeTransport,
  supportedHostFacts,
} from '../testing/fake-libvirt';
import { HostConnectionHooks } from './host-connection-hooks';
import { LibvirtHostConnection } from './host-connection';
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

beforeEach(() => {
  vi.useFakeTimers();
});

describe('connecting', () => {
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
});

describe('reconnecting', () => {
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
});

describe('calls', () => {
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
