import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { LibvirtClient } from '@rebroid/libvirt-rpc';
import { CallPool, type CallPoolOptions } from './call-pool';

const fakeClient = () => {
  let drop!: () => void;
  const closed = new Promise<void>((resolve) => (drop = resolve));
  const client = {
    closed,
    close: vi.fn(async () => drop()),
  };
  return { client: client as unknown as LibvirtClient, drop, raw: client };
};

const hung = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => (resolve = done));
  return { promise, resolve };
};

const signal = () => new AbortController().signal;

const poolOf = (options: Partial<CallPoolOptions> = {}) =>
  new CallPool({
    connections: 1,
    perConnection: 1,
    onePerSubject: false,
    initial: [fakeClient().client],
    open: () => Promise.reject(new Error('unused')),
    ...options,
  });

const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => vi.useFakeTimers());

describe('CallPool', () => {
  it('queues tasks beyond the limit of its connections', async () => {
    const pool = poolOf({ perConnection: 2 });
    const gates = [hung(), hung(), hung()];
    let running = 0;
    const runs = gates.map((gate) =>
      pool.run(
        async () => {
          running += 1;
          await gate.promise;
        },
        { signal: signal() },
      ),
    );
    await settle();

    expect(running).toBe(2);
    expect(pool.stats()).toEqual({ inFlight: 2, queued: 1 });
    gates[0].resolve();
    await settle();
    expect(running).toBe(3);
    gates[1].resolve();
    gates[2].resolve();
    await Promise.all(runs);
  });

  it('gives a task to the least busy connection', async () => {
    const [a, b] = [fakeClient(), fakeClient()];
    const pool = poolOf({
      connections: 2,
      perConnection: 2,
      initial: [a.client, b.client],
    });
    const used: LibvirtClient[] = [];
    const gate = hung();
    const runs = Array.from({ length: 4 }, () =>
      pool.run(
        async (client) => {
          used.push(client);
          await gate.promise;
        },
        { signal: signal() },
      ),
    );
    await settle();

    expect(used).toEqual([a.client, b.client, a.client, b.client]);
    gate.resolve();
    await Promise.all(runs);
  });

  it('runs one task per subject, and lets others pass the ones that wait', async () => {
    const pool = poolOf({ perConnection: 3, onePerSubject: true });
    const gate = hung();
    const started: string[] = [];
    const run = (subject: string) =>
      pool.run(
        async () => {
          started.push(subject);
          await gate.promise;
        },
        { signal: signal(), subject },
      );
    const runs = ['a', 'a', 'b'].map(run);
    await settle();

    expect(started).toEqual(['a', 'b']);
    gate.resolve();
    await Promise.all(runs);
    expect(started).toEqual(['a', 'b', 'a']);
  });

  it('takes a task aborted in the queue out of it without running it', async () => {
    const pool = poolOf();
    const gate = hung();
    const blocker = pool.run(() => gate.promise, { signal: signal() });
    const controller = new AbortController();
    const task = vi.fn();
    const queued = pool
      .run(task, { signal: controller.signal })
      .catch((error: unknown) => error);
    await settle();
    const reason = new Error('left');
    controller.abort(reason);

    expect(await queued).toBe(reason);
    expect(pool.stats()).toEqual({ inFlight: 1, queued: 0 });
    gate.resolve();
    await blocker;
    await settle();
    expect(pool.stats().inFlight).toBe(0);
    expect(task).not.toHaveBeenCalled();
  });

  it('opens a connection on first use and shares one open between callers', async () => {
    const open = vi.fn(async () => fakeClient().client);
    const pool = poolOf({ perConnection: 2, initial: [], open });

    await Promise.all([
      pool.run(async () => 1, { signal: signal() }),
      pool.run(async () => 2, { signal: signal() }),
    ]);

    expect(open).toHaveBeenCalledTimes(1);
  });

  it('names who holds it once a minute while it stays full', async () => {
    const onFull = vi.fn();
    const pool = poolOf({ perConnection: 2, onFull });
    const gate = hung();
    const runs = ['a', 'b'].map((subject) =>
      pool.run(() => gate.promise, { signal: signal(), subject }),
    );
    await settle(120_000);
    expect(onFull.mock.calls).toEqual([[['a', 'b']], [['a', 'b']]]);

    gate.resolve();
    await Promise.all(runs);
    await settle(120_000);
    expect(onFull).toHaveBeenCalledTimes(2);
  });

  describe('close', () => {
    it('fails queued tasks and refuses new ones', async () => {
      const pool = poolOf();
      const gate = hung();
      void pool.run(() => gate.promise, { signal: signal() });
      const queued = pool
        .run(async () => undefined, { signal: signal() })
        .catch((error: unknown) => error);
      await settle();

      void pool.close();
      expect(await queued).toMatchObject({ kind: 'HostUnavailable' });
      await expect(
        pool.run(async () => undefined, { signal: signal() }),
      ).rejects.toMatchObject({ kind: 'HostUnavailable' });
      gate.resolve();
    });

    it('lets a running task finish within the grace period before closing connections', async () => {
      const a = fakeClient();
      const pool = poolOf({ initial: [a.client] });
      const gate = hung();
      const running = pool.run(
        async () => {
          await gate.promise;
          return 'done';
        },
        { signal: signal() },
      );
      await settle();

      const closing = pool.close({ graceMs: 30_000 });
      await settle(1_000);
      expect(a.raw.close).not.toHaveBeenCalled();
      gate.resolve();

      expect(await running).toBe('done');
      await closing;
      expect(a.raw.close).toHaveBeenCalledTimes(1);
    });

    it('closes after the grace period even when a task is still running', async () => {
      const a = fakeClient();
      const pool = poolOf({ initial: [a.client] });
      void pool.run(() => hung().promise, { signal: signal() });
      await settle();

      const closing = pool.close({ graceMs: 2_000 });
      await settle(2_000);
      await closing;

      expect(a.raw.close).toHaveBeenCalledTimes(1);
    });
  });
});
