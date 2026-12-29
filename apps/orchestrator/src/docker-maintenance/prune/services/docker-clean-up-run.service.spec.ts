import { Logger } from '@nestjs/common';
import type { DockerPlatformPrunePort } from '../../../docker/contracts/docker-platform-prune.port';
import { DockerCleanUpRunService } from './docker-clean-up-run.service';

const none = { containers: [], networks: [], images: [], volumes: [] };
const choice = { ...none, images: ['a', 'b'], buildCache: true };
const settled = () => new Promise((resolve) => setImmediate(resolve));

function setup() {
  let end: (error?: Error) => void = () => undefined;
  const pruneAll = jest.fn<
    ReturnType<DockerPlatformPrunePort['pruneAll']>,
    Parameters<DockerPlatformPrunePort['pruneAll']>
  >(
    () =>
      new Promise((resolve, reject) => {
        end = (error) => (error ? reject(error) : resolve({} as never));
      }),
  );
  const runs = new DockerCleanUpRunService({ pruneAll } as never);
  return { runs, pruneAll, end: (error?: Error) => end(error) };
}

it('goes on in the background and says how far it is', async () => {
  const { runs, pruneAll, end } = setup();
  expect(runs.current().state).toBe('idle');
  expect(runs.start(choice)).toMatchObject({ state: 'running', chosen: 3 });
  const removed = { ...runs.current().removed, images: 1 };
  pruneAll.mock.calls[0][1]?.(removed);
  expect(runs.current()).toMatchObject({ state: 'running', removed });
  expect(() => runs.start(choice)).toThrow('Wait until it ends');
  end();
  await settled();
  expect(runs.current()).toMatchObject({
    state: 'finished',
    removed,
    finishedAt: expect.any(String),
  });
  expect(runs.start(choice).removed.images).toBe(0);
});

it('keeps what was removed when it fails, and logs why', async () => {
  const warn = jest.spyOn(Logger.prototype, 'warn').mockReturnValue();
  const { runs, pruneAll, end } = setup();
  runs.start(choice);
  pruneAll.mock.calls[0][1]?.({ ...runs.current().removed, images: 1 });
  end(new Error('socket hang up'));
  await settled();
  expect(runs.current()).toMatchObject({
    state: 'failed',
    removed: { images: 1 },
  });
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('socket hang up'));
});
