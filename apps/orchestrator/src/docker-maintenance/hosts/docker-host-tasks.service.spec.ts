import { expect, it, vi } from 'vitest';
import { LOCAL_ENGINE_HOST } from '@rebroid/engine-adapter/contracts';
import type { DockerTaskDefaultHosts } from '@rebroid/core/contracts/scheduled-tasks';
import type { DockerHostsPort } from '../../docker/contracts/docker-hosts.port';
import { jobLogRecorder } from '../../job-log/testing/job-log-recorder';
import { DockerHostTasksService } from './docker-host-tasks.service';

const home = LOCAL_ENGINE_HOST;
const cellar = '6c0f3cb4-3c43-4b4f-9a43-58e0ad7b4f10';
const attic = '7d1f4dc5-4d54-4c5a-8b54-69f1be8c5a21';
const removed = '8e2a5ed6-5e65-4d6b-9c65-7a02cf9d6b32';

const setup = (
  defaultHosts: DockerTaskDefaultHosts = 'own',
  { hasEngine = true } = {},
) => {
  const { log, jobs } = jobLogRecorder();
  const hosts = {
    list: async () => [
      ...(hasEngine
        ? [{ id: home, name: 'This machine', state: 'connected' }]
        : []),
      { id: attic, name: 'attic', state: 'unreachable' },
      { id: cellar, name: 'cellar', state: 'connected' },
    ],
  } as unknown as DockerHostsPort;
  const work = vi.fn(async (hostId: string) => {
    if (hostId === attic) throw new Error('The agent is away.');
  });
  const action = new DockerHostTasksService(hosts, log).action({
    kind: 'prune_images',
    defaultHosts,
    run: work,
    work: 'clean up',
  });
  const run = async (payload: Record<string, unknown> | null) =>
    action.run(payload, {
      taskName: 'Nightly',
      job: jobLogRecorder().log.start({ kind: 'unused' }),
    });
  return { action, jobs, run, work };
};
const workedOn = ({ work }: ReturnType<typeof setup>) =>
  work.mock.calls.map(([hostId]) => hostId);

it.each([null, { danglingOnly: true }, { hosts: null }])(
  'keeps a task that says nothing (%j) where its action starts',
  async (payload) => {
    const own = setup('own');
    await own.run(payload);
    expect(workedOn(own)).toEqual([home]);
    const all = setup('all');
    await all.run(payload);
    expect(workedOn(all)).toEqual([home, cellar]);
    expect(own.action.normalizePayload?.(payload)).toBeNull();
  },
);

it('has nothing to do on a server without an engine until agents are chosen', async () => {
  const world = setup('own', { hasEngine: false });
  await world.run(null);
  expect(world.jobs).toEqual([]);
  await world.run({ hosts: [cellar] });
  expect(workedOn(world)).toEqual([cellar]);
});

it('works on the hosts that were chosen, each with a job of its own', async () => {
  const world = setup();
  const hosts = [cellar, removed];
  expect(
    world.action.normalizePayload?.({ hosts, danglingOnly: true }),
  ).toEqual({ hosts });
  await world.run({ hosts });
  expect(workedOn(world)).toEqual([cellar]);
  expect(world.jobs).toEqual([
    expect.objectContaining({
      kind: 'prune_images',
      host: { id: cellar, name: 'cellar' },
      taskName: 'Nightly',
      end: 'succeeded',
    }),
  ]);
});

it('passes over one that is away only when all were chosen', async () => {
  const all = setup();
  await all.run({ hosts: 'all' });
  expect(workedOn(all)).toEqual([home, cellar]);

  const named = setup();
  await expect(named.run({ hosts: [attic, cellar] })).rejects.toThrow(
    'Could not clean up: attic.',
  );
  expect(workedOn(named)).toEqual([attic, cellar]);
  await expect(named.run({ hosts: [attic] })).rejects.toThrow(
    'The agent is away.',
  );
});

it('never turns a choice that it cannot use into the default', async () => {
  const world = setup();
  await expect(world.run({ hosts: [removed] })).rejects.toThrow(
    'None of the agents',
  );
  for (const hosts of ['everything', [], ['cellar'], 1]) {
    expect(() => world.action.normalizePayload?.({ hosts })).toThrow(
      'hosts must be',
    );
    await expect(world.run({ hosts })).rejects.toThrow('hosts must be');
  }
  expect(world.work).not.toHaveBeenCalled();
});
