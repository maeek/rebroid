import {
  isEngineUnavailable,
  markEngineUnavailable,
} from '../../../common/errors/engine-unavailable';
import {
  EnginePageReads,
  patienceMs,
  pingTimeoutMs,
  recheckMs,
} from './engine-page-reads';

const never = () => new Promise<never>(() => undefined);

const setup = () => {
  const ping = jest.fn<Promise<unknown>, [AbortSignal]>(() =>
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
  await jest.advanceTimersByTimeAsync(patienceMs + pingTimeoutMs);
  return read;
};

describe('reads for lists and pages', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('asks nothing extra of an engine that answers', async () => {
    const { ping, reads } = setup();
    await expect(reads.read(async () => ['a'])).resolves.toEqual(['a']);
    await jest.advanceTimersByTimeAsync(60_000);
    expect(ping).not.toHaveBeenCalled();
  });

  it('waits for a slow read of an engine that still answers a ping', async () => {
    const { ping, reads } = setup();
    ping.mockImplementation(
      () => new Promise((resolve) => setTimeout(resolve, pingTimeoutMs - 1)),
    );
    const slow = outcome(
      reads.read(
        () => new Promise((resolve) => setTimeout(resolve, 20_000, 'late')),
      ),
    );
    await jest.advanceTimersByTimeAsync(20_000);
    await expect(slow).resolves.toEqual({ value: 'late' });
    expect(ping).toHaveBeenCalledTimes(1);
  });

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
    await jest.advanceTimersByTimeAsync(3_000);
    await expect(slow).resolves.toEqual({ value: 'late' });
  });

  it('releases the waiting reads and fails the next ones at once', async () => {
    const world = setup();
    await expect(silence(world)).resolves.toMatchObject({ engineAway: true });

    const load = jest.fn(never);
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
    await jest.advanceTimersByTimeAsync(0);
    const load = jest.fn(never);
    await expect(outcome(reads.read(load))).resolves.toMatchObject({
      engineAway: true,
      error: { message: refused.message },
    });
    expect(load).not.toHaveBeenCalled();
    reads.stop();
  });

  it('notices on its own that the engine is back', async () => {
    const world = setup();
    await silence(world);
    world.ping.mockResolvedValue('OK');
    await jest.advanceTimersByTimeAsync(recheckMs);
    await expect(world.reads.read(async () => 'list')).resolves.toBe('list');
    const calls = world.ping.mock.calls.length;
    await jest.advanceTimersByTimeAsync(60_000);
    expect(world.ping).toHaveBeenCalledTimes(calls);
  });

  it('gives up a ping that gets no answer', async () => {
    const world = setup();
    await silence(world);
    expect(world.ping.mock.calls[0][0].aborted).toBe(true);
    world.reads.stop();
  });

  it('asks no more once it is stopped', async () => {
    const world = setup();
    await silence(world);
    const calls = world.ping.mock.calls.length;
    world.reads.stop();
    await jest.advanceTimersByTimeAsync(60_000);
    expect(world.ping).toHaveBeenCalledTimes(calls);
  });
});
