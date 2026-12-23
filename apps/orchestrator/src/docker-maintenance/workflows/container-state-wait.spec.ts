import {
  WorkloadContainerError,
  type WorkloadContainer,
  type WorkloadContainerFailure,
} from '../../docker/contracts/docker-workload-containers.port';
import { lookIntervalMs, waitForContainerState } from './container-state-wait';

type Look = Partial<WorkloadContainer> | WorkloadContainerFailure;
const ref = { id: 'a'.repeat(64), name: 'db' };

/** What a wait finds at each look. The last one stays. */
const waiting = (
  looks: Look[],
  options: Partial<Parameters<typeof waitForContainerState>[0]> = {},
) => {
  const read = jest.fn(async (): Promise<WorkloadContainer> => {
    const look = looks.length > 1 ? looks.shift()! : looks[0];
    if (typeof look === 'string') throw new WorkloadContainerError(look);
    return {
      ...ref,
      image: 'postgres:17',
      composeProject: null,
      state: 'running',
      health: null,
      removedWhenOff: false,
      ...look,
    };
  });
  let ended = false;
  const wait = waitForContainerState({
    containers: { read },
    ref,
    removedWhenOff: false,
    state: 'running',
    timeoutMs: 5_000,
    assertAllowed: () => undefined,
    ...options,
  }).finally(() => {
    ended = true;
  });
  wait.catch(() => undefined);
  return { read, wait, hasEnded: () => ended };
};

const nextLook = () => jest.advanceTimersByTimeAsync(lookIntervalMs);

describe('waiting for a container', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    // Node keeps the timers of its own signals.
    jest.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(new Error('expired')), ms);
      return controller.signal;
    });
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it.each<[string, Parameters<typeof waiting>[1], Look[], number]>([
    ['runs', {}, [{ state: 'off' }, { state: 'restarting' }, {}], 2],
    ['runs and is not paused', {}, [{ state: 'paused' }, {}], 1],
    ['is off', { state: 'shut-off' }, [{}, { state: 'off' }], 1],
    [
      'is healthy',
      { state: 'healthy' },
      [{ state: 'off' }, { health: 'starting' }, { health: 'healthy' }],
      2,
    ],
  ])('ends once it %s', async (_, options, looks, intervals) => {
    const { wait, hasEnded } = waiting(looks, options);
    for (let passed = 0; passed < intervals; passed += 1) {
      await jest.advanceTimersByTimeAsync(0);
      expect(hasEnded()).toBe(false);
      await nextLook();
    }
    await wait;
  });

  it('does not wait for the health of a container without a health check', async () => {
    await expect(
      waiting([{}], { state: 'healthy' }).wait,
    ).rejects.toMatchObject({
      message: 'The container has no health check.',
      outcome: 'unsupported',
    });
  });

  it('outlasts an engine that restarts', async () => {
    const { wait } = waiting(['engine-away', {}]);
    await nextLook();
    await wait;
  });

  it.each<[WorkloadContainerFailure, string]>([
    ['not-found', 'There is no container with this name.'],
    ['replaced', 'The container was recreated or renamed after it was chosen.'],
    ['renamed', 'The container was recreated or renamed after it was chosen.'],
    [
      'protected',
      'This container belongs to Rebroid, so workflows cannot use it.',
    ],
  ])('ends with a container that is %s', async (reason, message) => {
    await expect(waiting([reason], { state: 'shut-off' }).wait).rejects.toThrow(
      message,
    );
  });

  it('takes a container for off that the engine removes when it stops', async () => {
    const options = { removedWhenOff: true } as const;
    await waiting(['not-found'], { ...options, state: 'shut-off' }).wait;
    await waiting(['replaced'], { ...options, state: 'shut-off' }).wait;
    // It still exists, so nobody knows that it is off.
    await expect(
      waiting(['renamed'], { ...options, state: 'shut-off' }).wait,
    ).rejects.toThrow('recreated or renamed');
    await expect(waiting(['not-found'], options).wait).rejects.toThrow(
      'There is no container with this name.',
    );
  });

  it('gives up at its limit', async () => {
    const { wait } = waiting([{ health: 'unhealthy' }], { state: 'healthy' });
    await jest.advanceTimersByTimeAsync(5_000);
    await expect(wait).rejects.toMatchObject({
      message:
        'Timed out waiting for the health check of the container to pass.',
      outcome: 'failed',
    });
  });

  it('ends at once when the run is canceled or may not go on', async () => {
    const run = new AbortController();
    const canceled = waiting([{ state: 'off' }], { signal: run.signal });
    await jest.advanceTimersByTimeAsync(0);
    run.abort(new Error('canceled'));
    await expect(canceled.wait).rejects.toThrow('canceled');

    let allowed = true;
    const refused = waiting([{ state: 'off' }], {
      assertAllowed: () => {
        if (!allowed) throw new Error('off');
      },
    });
    await jest.advanceTimersByTimeAsync(0);
    allowed = false;
    await nextLook();
    await expect(refused.wait).rejects.toThrow('off');
    expect(refused.read).toHaveBeenCalledTimes(1);
  });
});
