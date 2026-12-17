import type { LibvirtClient } from '@rebroid/libvirt-rpc';
import { Logger } from '@nestjs/common';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import { CallPool } from './call-pool';
import { runHostCall, type CallObserver } from './host-call';

const setup = () => {
  const client = {
    closed: new Promise(() => undefined),
    close: async () => undefined,
  } as unknown as LibvirtClient;
  const pool = new CallPool({
    size: 1,
    initial: [client],
    abortedHoldMs: 0,
    open: () => Promise.reject(new Error('unused')),
  });
  const observer: jest.Mocked<CallObserver> = { call: jest.fn() };
  return { pool, observer };
};

const read = { procedure: 'testCall', kind: 'read' } as const;
const never = (_client: LibvirtClient, signal: AbortSignal) =>
  new Promise<never>((_resolve, reject) =>
    signal.addEventListener('abort', () => reject(signal.reason), {
      once: true,
    }),
  );

beforeEach(() => {
  jest.useFakeTimers();
  Logger.overrideLogger(false);
});
afterEach(() => jest.useRealTimers());

describe('runHostCall', () => {
  it('returns the value and reports ok', async () => {
    const { pool, observer } = setup();

    await expect(
      runHostCall(pool, 'h', read, async () => 7, observer),
    ).resolves.toBe(7);
    expect(observer.call).toHaveBeenCalledWith('h', 'testCall', 'ok', 0);
  });

  it('times out at the read deadline with Timeout, and at 30 s for lifecycle calls', async () => {
    const { pool, observer } = setup();
    const outcome = runHostCall(pool, 'h', read, never, observer).catch(
      (error: unknown) => error,
    );
    await jest.advanceTimersByTimeAsync(10_000);
    expect(await outcome).toMatchObject({ kind: 'Timeout' });

    const lifecycle = runHostCall(
      pool,
      'h',
      { procedure: 'start', kind: 'lifecycle' },
      never,
      observer,
    ).catch((error: unknown) => error);
    await jest.advanceTimersByTimeAsync(29_999);
    expect(observer.call).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(await lifecycle).toMatchObject({ kind: 'Timeout' });
  });

  it('rethrows the caller’s own abort reason and reports aborted', async () => {
    const { pool, observer } = setup();
    const controller = new AbortController();
    const reason = new Error('navigated away');
    const outcome = runHostCall(
      pool,
      'h',
      { ...read, signal: controller.signal },
      never,
      observer,
    ).catch((error: unknown) => error);
    await jest.advanceTimersByTimeAsync(0);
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
    const { pool, observer } = setup();
    const fn = jest.fn();
    const reason = new Error('early');

    await expect(
      runHostCall(
        pool,
        'h',
        { ...read, signal: AbortSignal.abort(reason) },
        fn,
        observer,
      ),
    ).rejects.toBe(reason);
    expect(fn).not.toHaveBeenCalled();
  });

  it('maps a failure to its safe kind and keeps the raw detail out of the error', async () => {
    const { pool, observer } = setup();

    const failure = await runHostCall(
      pool,
      'h',
      read,
      () => Promise.reject(new Error('secret path /root/x')),
      observer,
    ).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(LibvirtAdapterError);
    expect(String((failure as Error).message)).not.toContain('secret');
  });
});
