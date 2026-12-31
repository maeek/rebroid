import { describe, it, expect, beforeEach, vi, type Mocked } from 'vitest';
import type { LibvirtClient } from '@rebroid/libvirt-rpc';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import { CallPool } from './call-pool';
import { runHostCall, type CallObserver, type HostCalls } from './host-call';
import { HOST_LANES, type HostLane } from './host-lanes';

const setup = () => {
  const client = {
    closed: new Promise(() => undefined),
    close: async () => undefined,
  } as unknown as LibvirtClient;
  const lanes = Object.fromEntries(
    Object.entries(HOST_LANES).map(([name, limits]) => [
      name,
      new CallPool({
        ...limits,
        connections: 1,
        initial: [client],
        open: () => Promise.reject(new Error('unused')),
      }),
    ]),
  ) as Record<HostLane, CallPool>;
  const observer: Mocked<CallObserver> = { call: vi.fn() };
  const call: HostCalls['call'] = (options, fn) =>
    runHostCall(lanes, 'h', options, fn, observer);
  return { call, observer };
};

const read = { procedure: 'testCall', lane: 'read' } as const;
const never = (_client: LibvirtClient, signal: AbortSignal) =>
  new Promise<never>((_resolve, reject) =>
    signal.addEventListener('abort', () => reject(signal.reason), {
      once: true,
    }),
  );

beforeEach(() => {
  vi.useFakeTimers();
});

describe('runHostCall', () => {
  it('returns the value and reports ok', async () => {
    const { call, observer } = setup();

    await expect(call(read, async () => 7)).resolves.toBe(7);
    expect(observer.call).toHaveBeenCalledWith('h', 'testCall', 'ok', 0);
  });

  it('times out at the read deadline with Timeout, and at 30 s for changes', async () => {
    const { call, observer } = setup();
    const outcome = call(read, never).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await outcome).toMatchObject({ kind: 'Timeout' });

    const change = call(
      { procedure: 'start', lane: 'change', subject: 'a' },
      never,
    ).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(observer.call).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await change).toMatchObject({ kind: 'Timeout' });
  });

  it('rethrows the caller’s own abort reason and reports aborted', async () => {
    const { call, observer } = setup();
    const controller = new AbortController();
    const reason = new Error('navigated away');
    const outcome = call({ ...read, signal: controller.signal }, never).catch(
      (error: unknown) => error,
    );
    await vi.advanceTimersByTimeAsync(0);
    controller.abort(reason);

    expect(await outcome).toBe(reason);
    expect(observer.call).toHaveBeenCalledWith(
      'h',
      'testCall',
      'aborted',
      expect.any(Number),
    );
  });

  it('refuses a call whose signal already aborted, without running it', async () => {
    const { call } = setup();
    const fn = vi.fn();
    const reason = new Error('early');

    await expect(
      call({ ...read, signal: AbortSignal.abort(reason) }, fn),
    ).rejects.toBe(reason);
    expect(fn).not.toHaveBeenCalled();
  });

  it('maps a failure to its safe kind and keeps the raw detail out of the error', async () => {
    const { call } = setup();

    const failure = await call(read, () =>
      Promise.reject(new Error('secret path /root/x')),
    ).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(LibvirtAdapterError);
    expect(String((failure as Error).message)).not.toContain('secret');
  });

  it('says host_busy when the deadline passes before a change was sent', async () => {
    const { call } = setup();
    const change = {
      procedure: 'start',
      lane: 'change',
      subject: 'a',
    } as const;
    const first = call(change, never).catch((error: unknown) => error);
    const fn = vi.fn();
    const second = call({ ...change, deadlineMs: 10_000 }, fn).catch(
      (error: unknown) => error,
    );
    await vi.advanceTimersByTimeAsync(30_000);

    expect(await first).toMatchObject({ kind: 'Timeout', reason: undefined });
    expect(await second).toMatchObject({
      kind: 'Timeout',
      reason: 'host_busy',
    });
    expect(fn).not.toHaveBeenCalled();
  });

  it('runs the slow calls of a read one after another, within its deadline', async () => {
    const { call } = setup();
    const order: string[] = [];
    const step = (name: string) => async () => {
      order.push(`${name} starts`);
      await new Promise((resolve) => setTimeout(resolve, 6_000));
      order.push(`${name} ends`);
      return name;
    };
    const health = call({ ...read, subject: 'a' }, (_client, _signal, slow) =>
      Promise.all([slow(step('disks')), slow(step('memory'))]),
    ).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(10_000);

    expect(order).toEqual(['disks starts', 'disks ends', 'memory starts']);
    expect(await health).toMatchObject({ kind: 'Timeout' });
  });
});
