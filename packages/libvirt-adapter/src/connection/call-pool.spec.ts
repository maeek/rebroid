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
  });
});
