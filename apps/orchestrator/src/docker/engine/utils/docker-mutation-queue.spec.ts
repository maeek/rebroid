import { DockerMutationQueue, dockerResource } from './docker-mutation-queue';

const flush = () => new Promise((resolve) => setImmediate(resolve));

function deferred() {
  let release!: () => void;
  const done = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { done, release };
}

describe('DockerMutationQueue', () => {
  it('runs mutations on different resources together', async () => {
    const queue = new DockerMutationQueue();
    const started: string[] = [];
    const a = deferred();
    const b = deferred();
    const first = queue.run([dockerResource.container('a')], async () => {
      started.push('a');
      await a.done;
    });
    const second = queue.run([dockerResource.container('b')], async () => {
      started.push('b');
      await b.done;
    });
    await flush();
    expect(started).toEqual(['a', 'b']);
    a.release();
    b.release();
    await Promise.all([first, second]);
  });

  it('keeps submission order for a shared resource', async () => {
    const queue = new DockerMutationQueue();
    const started: string[] = [];
    const gate = deferred();
    const volume = dockerResource.volume('profile');
    const first = queue.run([volume], async () => {
      started.push('create');
      await gate.done;
    });
    const second = queue.run(
      [dockerResource.container('c'), volume],
      async () => {
        started.push('container');
      },
    );
    const unrelated = queue.run([dockerResource.container('d')], async () => {
      started.push('unrelated');
    });
    await flush();
    expect(started).toEqual(['create', 'unrelated']);
    gate.release();
    await Promise.all([first, second, unrelated]);
    expect(started).toEqual(['create', 'unrelated', 'container']);
  });

  it('does not let a later mutation overtake an earlier waiter on the same key', async () => {
    const queue = new DockerMutationQueue();
    const started: string[] = [];
    const gate = deferred();
    const first = queue.run(['x'], async () => {
      started.push('x');
      await gate.done;
    });
    const second = queue.run(['x', 'y'], async () => {
      started.push('x+y');
    });
    const third = queue.run(['y'], async () => {
      started.push('y');
    });
    await flush();
    expect(started).toEqual(['x']);
    gate.release();
    await Promise.all([first, second, third]);
    expect(started).toEqual(['x', 'x+y', 'y']);
  });

  it('runs a mutation without resources alone and is never overtaken', async () => {
    const queue = new DockerMutationQueue();
    const started: string[] = [];
    const before = deferred();
    const prune = deferred();
    const running = queue.run(['a'], async () => {
      started.push('a');
      await before.done;
    });
    const exclusive = queue.run(undefined, async () => {
      started.push('prune');
      await prune.done;
    });
    const after = queue.run(['b'], async () => {
      started.push('b');
    });
    await flush();
    expect(started).toEqual(['a']);
    before.release();
    await flush();
    expect(started).toEqual(['a', 'prune']);
    prune.release();
    await Promise.all([running, exclusive, after]);
    expect(started).toEqual(['a', 'prune', 'b']);
  });

  it('caps concurrent mutations', async () => {
    const queue = new DockerMutationQueue(2);
    const started: string[] = [];
    const gates = [deferred(), deferred(), deferred()];
    const runs = ['a', 'b', 'c'].map((key, index) =>
      queue.run([key], async () => {
        started.push(key);
        await gates[index].done;
      }),
    );
    await flush();
    expect(started).toEqual(['a', 'b']);
    gates[0].release();
    await flush();
    expect(started).toEqual(['a', 'b', 'c']);
    gates[1].release();
    gates[2].release();
    await Promise.all(runs);
  });

  it('releases keys after a failure and removes aborted waiters', async () => {
    const queue = new DockerMutationQueue();
    await expect(
      queue.run(['a'], async () => {
        throw new Error('Docker unavailable');
      }),
    ).rejects.toThrow('Docker unavailable');

    const gate = deferred();
    const active = queue.run(['a'], () => gate.done);
    const controller = new AbortController();
    const operation = jest.fn().mockResolvedValue(undefined);
    const aborted = queue.run(['a'], operation, { signal: controller.signal });
    const reason = new Error('cancelled');
    controller.abort(reason);
    await expect(aborted).rejects.toBe(reason);
    gate.release();
    await active;
    await expect(queue.run(['a'], async () => 'next')).resolves.toBe('next');
    expect(operation).not.toHaveBeenCalled();
  });

  it('rejects an invalid limit', () => {
    expect(() => new DockerMutationQueue(0)).toThrow(RangeError);
  });
});
