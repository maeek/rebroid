import type { LibvirtClient } from '@rebroid/libvirt-rpc';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import { CallPool } from './call-pool';

const fakeClient = () => {
  let drop!: () => void;
  const closed = new Promise<void>((resolve) => (drop = resolve));
  const client = {
    closed,
    close: jest.fn(async () => drop()),
  };
  return { client: client as unknown as LibvirtClient, drop, raw: client };
};

const hung = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => (resolve = done));
  return { promise, resolve };
};

const settle = (ms = 0) => jest.advanceTimersByTimeAsync(ms);

/** A task that, like libvirt-rpc, rejects at once when its signal aborts. */
const abortableTask =
  (started: () => void) => (_client: LibvirtClient, signal: AbortSignal) =>
    new Promise<void>((_resolve, reject) => {
      started();
      signal.addEventListener('abort', () => reject(signal.reason), {
        once: true,
      });
    });

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('CallPool', () => {
  it('runs tasks on the least busy connection and queues beyond the limit', async () => {
    const a = fakeClient();
    const pool = new CallPool({
      size: 1,
      maxInFlight: 2,
      initial: [a.client],
      open: () => Promise.reject(new Error('unused')),
    });
    const gates = [hung(), hung(), hung()];
    let running = 0;
    const runs = gates.map((gate) =>
      pool.run(async () => {
        running += 1;
        await gate.promise;
      }, new AbortController().signal),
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

  it('gives reads their own room on a connection, apart from slow calls', async () => {
    const a = fakeClient();
    const pool = new CallPool({
      size: 1,
      maxInFlight: 1,
      maxReadsInFlight: 2,
      initial: [a.client],
      open: () => Promise.reject(new Error('unused')),
    });
    const slow = [hung(), hung()];
    const reads = [hung(), hung(), hung()];
    const started: string[] = [];
    const signal = new AbortController().signal;
    const runs = [
      ...slow.map((gate, index) =>
        pool.run(async () => {
          started.push(`slow${index}`);
          await gate.promise;
        }, signal),
      ),
      ...reads.map((gate, index) =>
        pool.run(
          async () => {
            started.push(`read${index}`);
            await gate.promise;
          },
          signal,
          'read',
        ),
      ),
    ];
    await settle();

    // The second slow call waits, and does not hold back the reads queued behind it.
    expect(started).toEqual(['slow0', 'read0', 'read1']);
    expect(pool.stats()).toEqual({ inFlight: 3, queued: 2 });

    reads[0].resolve();
    await settle();
    expect(started).toEqual(['slow0', 'read0', 'read1', 'read2']);
    slow[0].resolve();
    await settle();
    expect(started).toContain('slow1');

    [...slow, ...reads].forEach((gate) => gate.resolve());
    await Promise.all(runs);
    await pool.close();
  });

  it('rejects an aborted caller at once but keeps the slot until the hold ends', async () => {
    const a = fakeClient();
    const pool = new CallPool({
      size: 1,
      maxInFlight: 1,
      abortedHoldMs: 5_000,
      initial: [a.client],
      open: () => Promise.reject(new Error('unused')),
    });
    const controller = new AbortController();
    const reason = new Error('timed out');
    let started = 0;
    const first = pool.run(
      abortableTask(() => (started += 1)),
      controller.signal,
    );
    const outcome = first.catch((error: unknown) => error);
    let secondStarted = false;
    const second = pool.run(async () => {
      secondStarted = true;
    }, new AbortController().signal);
    await settle();
    controller.abort(reason);

    expect(await outcome).toBe(reason);
    await settle(4_999);
    expect(secondStarted).toBe(false);
    expect(pool.stats()).toEqual({ inFlight: 1, queued: 1 });

    await settle(1);
    await second;
    expect(started).toBe(1);
    expect(secondStarted).toBe(true);
  });

  it('frees a held slot when its connection closes', async () => {
    const a = fakeClient();
    const pool = new CallPool({
      size: 1,
      maxInFlight: 1,
      initial: [a.client],
      open: () => Promise.reject(new LibvirtAdapterError('ConnectionLost')),
    });
    const controller = new AbortController();
    const aborted = pool
      .run(
        abortableTask(() => undefined),
        controller.signal,
      )
      .catch(() => undefined);
    await settle();
    controller.abort(new Error('x'));
    await aborted;
    expect(pool.stats().inFlight).toBe(1);

    a.drop();
    await settle();

    expect(pool.stats().inFlight).toBe(0);
  });

  it('does not hold the slot of a call aborted while it waited in the queue', async () => {
    const a = fakeClient();
    const pool = new CallPool({
      size: 1,
      maxInFlight: 1,
      initial: [a.client],
      open: () => Promise.reject(new Error('unused')),
    });
    const gate = hung();
    const blocker = pool.run(() => gate.promise, new AbortController().signal);
    const controller = new AbortController();
    const queued = pool
      .run(async () => undefined, controller.signal)
      .catch((error: unknown) => error);
    await settle();
    controller.abort(new Error('left'));
    await queued;

    expect(pool.stats()).toEqual({ inFlight: 1, queued: 0 });
    gate.resolve();
    await blocker;
    await settle();
    expect(pool.stats().inFlight).toBe(0);
  });

  it('opens a connection on first use and shares one open between callers', async () => {
    const a = fakeClient();
    const open = jest.fn(async () => a.client);
    const pool = new CallPool({ size: 1, open });

    await Promise.all([
      pool.run(async () => 1, new AbortController().signal),
      pool.run(async () => 2, new AbortController().signal),
    ]);

    expect(open).toHaveBeenCalledTimes(1);
  });

  describe('close', () => {
    it('fails queued tasks and refuses new ones', async () => {
      const a = fakeClient();
      const pool = new CallPool({
        size: 1,
        maxInFlight: 1,
        initial: [a.client],
        open: () => Promise.reject(new Error('unused')),
      });
      const gate = hung();
      void pool.run(() => gate.promise, new AbortController().signal);
      const queued = pool
        .run(async () => undefined, new AbortController().signal)
        .catch((error: unknown) => error);
      await settle();

      void pool.close();
      expect(await queued).toMatchObject({ kind: 'HostUnavailable' });
      await expect(
        pool.run(async () => undefined, new AbortController().signal),
      ).rejects.toMatchObject({ kind: 'HostUnavailable' });
      gate.resolve();
    });

    it('lets a running task finish within the grace period before closing connections', async () => {
      const a = fakeClient();
      const pool = new CallPool({
        size: 1,
        initial: [a.client],
        open: () => Promise.reject(new Error('unused')),
      });
      const gate = hung();
      const running = pool.run(async () => {
        await gate.promise;
        return 'done';
      }, new AbortController().signal);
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
      const pool = new CallPool({
        size: 1,
        initial: [a.client],
        open: () => Promise.reject(new Error('unused')),
      });
      void pool.run(() => hung().promise, new AbortController().signal);
      await settle();

      const closing = pool.close({ graceMs: 2_000 });
      await settle(2_000);
      await closing;

      expect(a.raw.close).toHaveBeenCalledTimes(1);
    });
  });
});
