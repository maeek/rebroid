import { describe, it, expect, beforeEach, vi, type Mocked } from 'vitest';
import type { LibvirtClient } from '@rebroid/libvirt-rpc';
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
});
