import { it, expect, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { LOCAL_ENGINE_HOST } from '@rebroid/engine-adapter/contracts';
import type { DockerHostsPort } from '../../../docker/contracts/docker-hosts.port';
import type { DockerPlatformPrunePort } from '../../../docker/contracts/docker-platform-prune.port';
import { DockerCleanUpRunService } from './docker-clean-up-run.service';
import { jobLogRecorder } from '../../../job-log/testing/job-log-recorder';

const home = LOCAL_ENGINE_HOST;
const far = '6c0f3cb4-3c43-4b4f-9a43-58e0ad7b4f10';
const none = { containers: [], networks: [], images: [], volumes: [] };
const choice = { ...none, images: ['a', 'b'], buildCache: true };
const settled = () => new Promise((resolve) => setImmediate(resolve));

function setup() {
  const { log, jobs } = jobLogRecorder();
  let end: (error?: Error) => void = () => undefined;
  const pruneAll = vi.fn<DockerPlatformPrunePort['pruneAll']>(
    () =>
      new Promise((resolve, reject) => {
        end = (error) => (error ? reject(error) : resolve({} as never));
      }),
  );
  const of = vi.fn((_hostId: string) => ({ pruneAll }) as never);
  const hosts = {
    list: async () => [
      { id: home, name: 'This machine' },
      { id: far, name: 'cellar' },
    ],
    remote: (hostId: string) => {
      if (hostId !== far) throw new Error('There is no Docker host');
    },
  } as unknown as DockerHostsPort;
  const runs = new DockerCleanUpRunService({ of }, hosts, log);
  const start = async (hostId = home, by?: string) => {
    const run = runs.start(hostId, choice, by);
    await settled();
    return run;
  };
  return {
    jobs,
    of,
    runs,
    start,
    pruneAll,
    end: (error?: Error) => end(error),
  };
}

it('goes on in the background and says how far it is', async () => {
  const { runs, start, pruneAll, end } = setup();
  expect(runs.current(home).state).toBe('idle');
  await expect(start()).resolves.toMatchObject({
    state: 'running',
    chosen: 3,
  });
  const removed = { ...runs.current(home).removed, images: 1 };
  pruneAll.mock.calls[0][1]?.removed?.(removed);
  expect(runs.current(home)).toMatchObject({ state: 'running', removed });
  expect(() => runs.start(home, choice)).toThrow('Wait until it ends');
  end();
  await settled();
  expect(runs.current(home)).toMatchObject({
    state: 'finished',
    removed,
    finishedAt: expect.any(String),
  });
  expect(runs.start(home, choice).removed.images).toBe(0);
});

it('keeps what was removed when it fails, and logs why', async () => {
  const warn = vi.spyOn(Logger.prototype, 'warn').mockReturnValue();
  const { runs, start, pruneAll, end } = setup();
  await start();
  pruneAll.mock.calls[0][1]?.removed?.({
    ...runs.current(home).removed,
    images: 1,
  });
  end(new Error('socket hang up'));
  await settled();
  expect(runs.current(home)).toMatchObject({
    state: 'failed',
    removed: { images: 1 },
  });
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('socket hang up'));
});

it('writes down what stayed and why', async () => {
  const { jobs, start, pruneAll, end } = setup();
  await start(home, 'ada');
  const watcher = pruneAll.mock.calls[0][1];
  watcher?.item?.({
    kind: 'image',
    id: 'sha256:0123456789abcdef',
    name: null,
    keptBecause: 'another image is built on it',
  });
  watcher?.item?.({ kind: 'image', id: 'b', name: 'b:1', keptBecause: null });
  end();
  await settled();
  expect(jobs).toEqual([
    expect.objectContaining({
      kind: 'docker_clean_up',
      host: { id: home, name: 'This machine' },
      startedByUserId: 'ada',
      facts: { removed: 1, kept: 1 },
      lines: [
        'warning: Kept image 0123456789ab: another image is built on it',
        'success: Removed image b:1',
      ],
      end: 'succeeded',
    }),
  ]);
});

it('runs one for each host, and none for a host that is away', async () => {
  const { jobs, of, runs, start } = setup();
  await start();
  await start(far);
  expect(of.mock.calls).toEqual([[home], [far]]);
  expect(jobs.map(({ host }) => host?.name)).toEqual([
    'This machine',
    'cellar',
  ]);
  expect(() => runs.start('gone', choice)).toThrow('There is no Docker host');
  expect(runs.current('gone').state).toBe('idle');
});
