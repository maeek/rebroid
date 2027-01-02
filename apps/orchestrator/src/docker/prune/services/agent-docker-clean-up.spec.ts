import { describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import type { DockerCleanUpSettings } from '@rebroid/core/contracts/docker-clean-up';
import { EngineError } from '@rebroid/engine-adapter/contracts';
import {
  fakeContainer,
  fakeEnginePorts,
  fakeImage,
  fakeNetwork,
  fakeVolume,
  seededEngineState,
  type FakeContainerFields,
} from '@rebroid/engine-adapter/testing';
import type { DockerHostsPort } from '../../contracts/docker-hosts.port';
import { AgentDockerCleanUp } from './agent-docker-clean-up';

const hostId = '6c0f3cb4-3c43-4b4f-9a43-58e0ad7b4f10';
const everything: DockerCleanUpSettings = {
  containers: { include: true, days: 0 },
  networks: { include: true, days: 0 },
  images: { include: true, scope: 'all', days: 0 },
  volumes: { include: true },
  buildCache: { include: true, days: 0 },
};
const compose = (project: string) => ({
  'com.docker.compose.project': project,
});
const managed = { 'com.rebroid.managed': 'true' };
const volumeName = (digit: string) => digit.repeat(64);
const stopped = (name: string, fields: Partial<FakeContainerFields> = {}) =>
  fakeContainer({ name, running: false, image: `${name}:1`, ...fields });
const agent = fakeContainer({
  name: 'rebroid-agent',
  image: 'ghcr.io/maeek/rebroid/host-agent:v1.1.0',
  labels: compose('agent'),
});

function setup(
  has: {
    containers?: ReturnType<typeof fakeContainer>[];
    images?: ReturnType<typeof fakeImage>[];
    networks?: ReturnType<typeof fakeNetwork>[];
    volumes?: ReturnType<typeof fakeVolume>[];
  },
  settings: Partial<DockerCleanUpSettings> = {},
) {
  const state = seededEngineState();
  const { containers = [], images = [], networks = [], volumes = [] } = has;
  Object.assign(state, {
    containers: [agent, ...containers],
    images,
    networks,
    volumes,
  });
  const engine = fakeEnginePorts({ hostId, state });
  const cleanUp = new AgentDockerCleanUp(
    hostId,
    { remote: () => ({ ports: engine.ports }) } as unknown as DockerHostsPort,
    new ConfigService({ app: {} }),
    { current: () => ({ ...everything, ...settings }), update: vi.fn() },
  );
  const item = vi.fn();
  const kept = () =>
    item.mock.calls
      .map(([result]) => result)
      .filter(({ keptBecause }) => keptBecause !== null)
      .map(({ name, keptBecause }) => [name, keptBecause]);
  return { cleanUp, engine, item, kept, state };
}
const names = (items: { name: string | null }[]) =>
  items.map(({ name }) => name);

describe(AgentDockerCleanUp.name, () => {
  it('removes what is unused and nothing that a Rebroid owns', async () => {
    const world = {
      containers: [
        stopped('web', { labels: compose('shop') }),
        fakeContainer({ name: 'running', volumes: [volumeName('3')] }),
        stopped('device', { labels: managed }),
        stopped('helper', { labels: compose('agent') }),
        stopped('db-before-0a1b2c3d'),
        stopped('db'),
      ],
      networks: [
        fakeNetwork('bridge'),
        fakeNetwork('shop', compose('shop')),
        fakeNetwork('agent', compose('agent')),
        fakeNetwork('device', managed),
        Object.assign(fakeNetwork('template'), { ConfigOnly: true }),
      ],
      volumes: [
        fakeVolume(volumeName('1')),
        fakeVolume(volumeName('2'), managed),
        fakeVolume(volumeName('3')),
        fakeVolume('postgres-data'),
      ],
    };
    const { cleanUp, state } = setup(world);
    const preview = await cleanUp.preview();
    expect(names(preview.containers)).toEqual(['web']);
    expect(names(preview.networks)).toEqual(['shop']);
    expect(names(preview.volumes)).toEqual([volumeName('1')]);
    expect(preview.buildCache).toEqual({ count: 1, sizeBytes: 300 });
    expect(state.containers).toHaveLength(7);

    await expect(cleanUp.pruneAll()).resolves.toMatchObject({
      containers: 1,
      networks: 1,
      volumes: 1,
      buildCacheBytes: 300,
    });
    expect(state.containers.map(({ Name }) => Name)).not.toContain('/web');
  });

  it('counts what a container uses that goes as well', async () => {
    const volume = volumeName('1');
    const { cleanUp } = setup({
      containers: [stopped('web', { volumes: [volume] })],
      images: [fakeImage('web:1')],
      volumes: [fakeVolume(volume)],
    });
    const preview = await cleanUp.preview();
    expect(names(preview.images)).toEqual(['web:1']);
    expect(names(preview.volumes)).toEqual([volume]);
  });

  describe('images', () => {
    const untagged = Object.assign(fakeImage('old:1'), { RepoTags: [] });
    const twoNames = Object.assign(fakeImage('a:1'), {
      RepoTags: ['a:1', 'b:1'],
    });
    const images = [
      untagged,
      twoNames,
      fakeImage('redis:7'),
      fakeImage('web:1'),
      fakeImage('ghcr.io/maeek/rebroid/host-agent:v1.0.0'),
      fakeImage('built:1', managed),
    ];
    const web = fakeContainer({ name: 'web', image: 'web:1' });

    it('takes untagged ones, or all that nothing uses', async () => {
      const all = setup({ containers: [web], images });
      expect(names((await all.cleanUp.preview()).images)).toEqual([
        'old',
        'redis:7',
      ]);
      const few = setup(
        { containers: [web], images },
        { images: { include: true, scope: 'untagged', days: 0 } },
      );
      expect(names((await few.cleanUp.preview()).images)).toEqual(['old']);
    });

    it.each([
      ['a machine', stopped('device', { labels: managed })],
      [
        'the console',
        fakeContainer({ name: 'app', image: 'ghcr.io/maeek/rebroid/app:v1' }),
      ],
    ])('leaves them to another Rebroid that has %s there', async (_, other) => {
      const { cleanUp } = setup({ containers: [other], images });
      expect((await cleanUp.preview()).images).toEqual([]);
      await expect(cleanUp.pruneImages()).resolves.toEqual([]);
    });
  });

  it('goes on after a refusal, in words of its own', async () => {
    const { cleanUp, engine, item, kept, state } = setup({
      containers: [stopped('web'), stopped('guarded')],
    });
    const remove = vi.spyOn(engine.ports.containers, 'remove');
    remove.mockRejectedValueOnce(new EngineError('conflict', 'Driver: /var'));
    await cleanUp.pruneContainers({ item });
    expect(kept()).toEqual([['web', 'it is in use']]);
    expect(state.containers.map(({ Name }) => Name)).not.toContain('/guarded');

    remove.mockRejectedValueOnce(new EngineError('not-found'));
    await expect(cleanUp.pruneContainers({ item })).resolves.toEqual([]);
    expect(kept()).toHaveLength(1);
  });

  it('stops when an answer is lost, and sends nothing twice', async () => {
    const { cleanUp, engine } = setup({
      containers: [stopped('web'), stopped('db')],
    });
    const remove = vi
      .spyOn(engine.ports.containers, 'remove')
      .mockRejectedValue(new EngineError('connection-lost'));
    await expect(cleanUp.pruneContainers()).rejects.toThrow(
      'the container web may have been removed',
    );
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('says so when an agent is too old for the build cache', async () => {
    const { cleanUp, engine } = setup({});
    const old = new EngineError('unsupported');
    engine.fail('system.unusedBuildCache', old);
    engine.fail('system.pruneBuildCache', old);
    await expect(cleanUp.preview()).resolves.toMatchObject({
      buildCache: null,
    });
    const warning = vi.fn();
    await expect(cleanUp.pruneBuildCache({ warning })).resolves.toBeNull();
    expect(warning).toHaveBeenCalledWith(expect.stringContaining('too old'));
  });
});
