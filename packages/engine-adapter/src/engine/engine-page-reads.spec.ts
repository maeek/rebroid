import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  isEngineUnavailable,
  markEngineUnavailable,
} from '../contracts/engine-unavailable';
import {
  EnginePageReads,
  patienceMs,
  pingTimeoutMs,
} from './engine-page-reads';

const never = () => new Promise<never>(() => undefined);

const setup = () => {
  const ping = vi.fn<(...args: [AbortSignal]) => Promise<unknown>>(() =>
    Promise.resolve('OK'),
  );
  return { ping, reads: new EnginePageReads(ping) };
};

/** Settles the promise into a value, so that nothing is left unhandled while the clock moves. */
const outcome = (read: Promise<unknown>) =>
  read.then(
    (value) => ({ value }),
    (error: unknown) => ({ error, engineAway: isEngineUnavailable(error) }),
  );

const silence = async ({ ping, reads }: ReturnType<typeof setup>) => {
  ping.mockImplementation(never);
  const read = outcome(reads.read(never));
  await vi.advanceTimersByTimeAsync(patienceMs + pingTimeoutMs);
  return read;
};

describe('reads for lists and pages', () => {
  beforeEach(() => vi.useFakeTimers());

  it('counts an error of the engine as an answer', async () => {
    const { ping, reads } = setup();
    ping.mockRejectedValue(
      Object.assign(new Error('server error'), { statusCode: 500 }),
    );
    const slow = outcome(
      reads.read(
        () => new Promise((resolve) => setTimeout(resolve, 3_000, 'late')),
      ),
    );
    await vi.advanceTimersByTimeAsync(3_000);
    await expect(slow).resolves.toEqual({ value: 'late' });
  });

  it('releases the waiting reads and fails the next ones at once', async () => {
    const world = setup();
    await expect(silence(world)).resolves.toMatchObject({ engineAway: true });

    const load = vi.fn(never);
    await expect(outcome(world.reads.read(load))).resolves.toMatchObject({
      engineAway: true,
      error: { message: 'The container engine does not answer.' },
    });
    expect(load).not.toHaveBeenCalled();
    world.reads.stop();
  });

  it('checks at once after a refused connection and keeps its reason', async () => {
    const { ping, reads } = setup();
    const refused = new Error('connect ECONNREFUSED /var/run/docker.sock');
    markEngineUnavailable(refused);
    ping.mockRejectedValue(refused);
    await expect(
      outcome(reads.read(() => Promise.reject(refused))),
    ).resolves.toMatchObject({ error: refused });
    await vi.advanceTimersByTimeAsync(0);
    const load = vi.fn(never);
    await expect(outcome(reads.read(load))).resolves.toMatchObject({
      engineAway: true,
      error: { message: refused.message },
    });
    expect(load).not.toHaveBeenCalled();
    reads.stop();
  });
});
