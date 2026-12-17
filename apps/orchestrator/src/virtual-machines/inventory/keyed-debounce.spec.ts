import { KeyedDebounce } from './keyed-debounce';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('KeyedDebounce', () => {
  const make = () => {
    const errors: [string, unknown][] = [];
    const debounce = new KeyedDebounce(100, 300, (key, error) =>
      errors.push([key, error]),
    );
    return { debounce, errors };
  };

  it('runs a key once after it was quiet for the delay', async () => {
    const { debounce } = make();
    const task = jest.fn(async () => undefined);
    debounce.schedule('a', task);
    await jest.advanceTimersByTimeAsync(60);
    debounce.schedule('a', task);
    await jest.advanceTimersByTimeAsync(99);
    expect(task).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('runs at most max-wait after the first request under a steady stream', async () => {
    const { debounce } = make();
    const task = jest.fn(async () => undefined);
    for (let elapsed = 0; elapsed < 300; elapsed += 50) {
      debounce.schedule('a', task);
      await jest.advanceTimersByTimeAsync(50);
    }
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('never overlaps tasks of one key and runs again for requests that arrived meanwhile', async () => {
    const { debounce } = make();
    let release!: () => void;
    let active = 0;
    let peak = 0;
    const task = jest.fn(async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise<void>((resolve) => (release = resolve));
      active -= 1;
    });
    debounce.schedule('a', task);
    await jest.advanceTimersByTimeAsync(100);
    debounce.schedule('a', task);
    await jest.advanceTimersByTimeAsync(100);
    expect(task).toHaveBeenCalledTimes(1);

    release();
    await jest.advanceTimersByTimeAsync(0);
    release();
    await jest.advanceTimersByTimeAsync(0);

    expect(task).toHaveBeenCalledTimes(2);
    expect(peak).toBe(1);
  });

  it('reports a failing task and goes on', async () => {
    const { debounce, errors } = make();
    const failure = new Error('boom');
    debounce.schedule('a', () => Promise.reject(failure));
    await jest.advanceTimersByTimeAsync(100);

    expect(errors).toEqual([['a', failure]]);
  });

  it('cancels waiting tasks by key prefix, and nothing runs after dispose', async () => {
    const { debounce } = make();
    const kept = jest.fn(async () => undefined);
    const dropped = jest.fn(async () => undefined);
    debounce.schedule('h1/a', dropped);
    debounce.schedule('h2/a', kept);
    debounce.cancel('h1/');
    await jest.advanceTimersByTimeAsync(100);
    expect(dropped).not.toHaveBeenCalled();
    expect(kept).toHaveBeenCalledTimes(1);

    debounce.schedule('h2/b', kept);
    debounce.dispose();
    await jest.advanceTimersByTimeAsync(200);
    expect(kept).toHaveBeenCalledTimes(1);
  });
});
