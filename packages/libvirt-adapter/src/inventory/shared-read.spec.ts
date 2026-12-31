import { describe, it, expect, vi } from 'vitest';
import { SharedRead } from './shared-read';

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
};

describe('SharedRead', () => {
  it('answers concurrent readers of one key with one read', async () => {
    const gate = deferred<number>();
    const read = vi.fn(() => gate.promise);
    const shared = new SharedRead<string, number>(1_000, read);

    const readers = [shared.get('a'), shared.get('a'), shared.get('a')];
    gate.resolve(7);

    expect(await Promise.all(readers)).toEqual([7, 7, 7]);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('keeps a value for its time only, per key', async () => {
    let now = 0;
    let next = 0;
    const read = vi.fn(async () => (next += 1));
    const shared = new SharedRead<string, number>(1_000, read, () => now);

    expect(await shared.get('a')).toBe(1);
    now = 999;
    expect(await shared.get('a')).toBe(1);
    expect(await shared.get('b')).toBe(2);
    now = 1_000;
    expect(await shared.get('a')).toBe(3);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('reads again after forgetting a key', async () => {
    let next = 0;
    const shared = new SharedRead<string, number>(
      1_000,
      async () => (next += 1),
      () => 0,
    );

    expect(await shared.get('a')).toBe(1);
    shared.forget('a');
    expect(await shared.get('a')).toBe(2);
  });

  it('does not keep a failure', async () => {
    const read = vi
      .fn<(key: string) => Promise<number>>()
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValueOnce(4);
    const shared = new SharedRead<string, number>(1_000, read, () => 0);

    await expect(shared.get('a')).rejects.toThrow('down');
    expect(await shared.get('a')).toBe(4);
  });

  it("ends only the aborted reader's wait", async () => {
    const gate = deferred<number>();
    const shared = new SharedRead<string, number>(1_000, () => gate.promise);
    const controller = new AbortController();

    const stopped = shared.get('a', controller.signal);
    const waiting = shared.get('a');
    controller.abort(new DOMException('stopped', 'AbortError'));
    await expect(stopped).rejects.toMatchObject({ name: 'AbortError' });

    gate.resolve(9);
    expect(await waiting).toBe(9);
    await expect(shared.get('b', controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });
  });
});
