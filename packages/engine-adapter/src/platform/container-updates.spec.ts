import { setTimeout as delay } from 'node:timers/promises';
import { LOCAL_ENGINE_HOST } from '../contracts/engine-ports';
import {
  fakeContainer,
  fakeEngineGuard,
  fakeId,
  fakeImage,
  fakeNetwork,
  openFakeEngine,
  type FakeEngine,
} from '../testing';
import { localEnginePorts } from './local-engine-ports';

const hostId = LOCAL_ENGINE_HOST;
const oldImage = `sha256:${fakeId('old image')}`;
const newImage = `sha256:${fakeId('postgres:17')}`;

describe('the update of a container', () => {
  let fake: FakeEngine;

  beforeEach(async () => {
    fake = await openFakeEngine();
    const { state } = fake;
    // The name of its image has moved on since it was created.
    state.container('db').Image = oldImage;
    state.images = [fakeImage('postgres:16', {}, oldImage)];
  });

  afterEach(() => fake.close());

  const portsOf = () =>
    localEnginePorts({
      hostId,
      engine: fake.engine,
      guard: fakeEngineGuard,
      updateChecks: { pollMs: 2, steadyMs: 6, healthyWithinMs: 40 },
    }).containers;

  const update = async (container = 'db') => {
    const ports = portsOf();
    const { id } = await ports.startUpdate({ hostId, id: container });
    for (;;) {
      const progress = await ports.updateProgress({ hostId, id });
      if (
        ['updated', 'unchanged', 'restored', 'failed'].includes(progress.phase)
      )
        return progress;
      await delay(2);
    }
  };

  /** Runs when the new container starts, whatever it is called. */
  const whenStarted = (change: (state: object) => void) => {
    const { state } = fake;
    const start = state.start.bind(state);
    state.start = (reference) => {
      start(reference);
      const container = state.container(reference);
      if (container.Id !== fakeId('db')) change(container);
    };
  };

  const expectOldOneBack = () => {
    const { state } = fake;
    expect(state.containers).toHaveLength(4);
    expect(state.container('db')).toMatchObject({
      Id: fakeId('db'),
      Image: oldImage,
      State: { Running: true },
    });
  };

  it('puts a container with the new image in its place', async () => {
    const progress = await update();
    const { state } = fake;
    const now = state.container('db');
    expect(progress).toMatchObject({
      phase: 'updated',
      name: 'db',
      containerId: now.Id,
      message: null,
    });
    expect(now.Id).not.toBe(fakeId('db'));
    expect(now).toMatchObject({ Image: newImage, State: { Running: true } });
    expect(state.containers).toHaveLength(4);
  });

  const networksOf = (container: string) =>
    Object.keys(
      fake.state.container(container).NetworkSettings.Networks,
    ).sort();

  it('keeps it on the networks it is on, and off the one it was detached from', async () => {
    const { state } = fake;
    const { networks } = localEnginePorts({
      hostId,
      engine: fake.engine,
      guard: fakeEngineGuard,
    });
    state.networks.push(fakeNetwork('shop'));
    state.container('db').HostConfig.NetworkMode = 'shop';
    await networks.connect({ hostId, id: 'empty' }, 'db', {
      ipv4Address: '172.20.0.9',
      ipv6Address: null,
      aliases: ['store'],
    });

    await expect(update()).resolves.toMatchObject({ phase: 'updated' });
    expect(networksOf('db')).toEqual(['empty', 'lab']);
    expect(state.container('db').NetworkSettings.Networks.empty).toMatchObject({
      IPAMConfig: { IPv4Address: '172.20.0.9' },
      Aliases: ['store'],
    });
  });

  it('does not put a container back on the only network it was detached from', async () => {
    const { state } = fake;
    state.container('db').HostConfig.NetworkMode = 'lab';
    state.detach('lab', 'db');
    await expect(update()).resolves.toMatchObject({ phase: 'updated' });
    expect(networksOf('db')).toEqual([]);
    expect(state.container('db').HostConfig.NetworkMode).toBe('none');
  });

  it('leaves a container that was off as it was, off', async () => {
    fake.state.stop('db');
    await expect(update()).resolves.toMatchObject({ phase: 'updated' });
    expect(fake.state.container('db')).toMatchObject({
      Image: newImage,
      State: { Running: false },
    });
  });

  it.each([
    [
      'stops',
      { State: { Running: false, ExitCode: 3 } },
      'The new container stopped with exit code 3.',
    ],
    [
      'fails its health check',
      { State: { Running: true, Health: { Status: 'unhealthy' } } },
      'The new container failed its own health check.',
    ],
    [
      'starts over and over',
      { RestartCount: 1 },
      'The new container stopped with exit code undefined.',
    ],
  ])('brings the old one back when the new one %s', async (_case, now, why) => {
    whenStarted((container) => Object.assign(container, now));
    await expect(update()).resolves.toMatchObject({
      phase: 'restored',
      containerId: fakeId('db'),
      message: why,
    });
    expectOldOneBack();
  });

  it('waits for a health check that is still starting', async () => {
    whenStarted((container) => {
      const State = { Running: true, Health: { Status: 'starting' } };
      Object.assign(container, { State });
      setTimeout(() => (State.Health.Status = 'healthy'), 15);
    });
    await expect(update()).resolves.toMatchObject({ phase: 'updated' });
  });

  it('stops nothing when the engine refuses the new container', async () => {
    fake.on(/^POST \/containers\/create$/, (_request, response) => {
      response.writeHead(409).end('{"message":"secret of the engine"}');
    });
    await expect(update()).resolves.toMatchObject({
      phase: 'restored',
      message: 'The container engine refused the new container.',
    });
    expectOldOneBack();
    expect(fake.changes().join()).not.toContain('/stop');
  });

  it('changes nothing when the pull fails', async () => {
    fake.on(/^POST \/images\/create$/, (_request, response) => {
      response.writeHead(404).end('{"message":"no such image"}');
    });
    await expect(update()).resolves.toMatchObject({ phase: 'failed' });
    expectOldOneBack();
  });

  it('says where the old one is when it cannot be put back', async () => {
    whenStarted((container) =>
      Object.assign(container, { State: { Running: false } }),
    );
    const { state } = fake;
    const rename = state.rename.bind(state);
    state.rename = (reference, name) => {
      if (reference === fakeId('db') && name === 'db') throw new Error('no');
      rename(reference, name);
    };
    const { phase, message } = await update();
    expect(phase).toBe('failed');
    expect(message).toMatch(/Look for db-before-[0-9a-f]{8} or db\.$/);
    expect(state.containers).toContainEqual(
      expect.objectContaining({ Id: fakeId('db') }),
    );
  });

  it('never removes a container that somebody else gave the name', async () => {
    const { state } = fake;
    const rename = state.rename.bind(state);
    state.rename = (reference, name) => {
      rename(reference, name);
      if (name.startsWith('db-before-'))
        state.containers.push(fakeContainer({ name: 'db', id: fakeId('new') }));
    };
    await expect(update()).resolves.toMatchObject({ phase: 'failed' });
    expect(state.container('db').Id).toBe(fakeId('new'));
    expect(state.containers).toContainEqual(
      expect.objectContaining({ Id: fakeId('db') }),
    );
    expect(state.containers).toHaveLength(5);
  });

  it('joins the running update of the same container', async () => {
    const ports = portsOf();
    const ref = { hostId, id: 'db' };
    const [first, second] = await Promise.all([
      ports.startUpdate(ref),
      ports.startUpdate(ref),
    ]);
    expect(second).toEqual(first);
  });

  it.each([
    ['one exact image', { Config: { Image: 'postgres@sha256:0f' } }],
    ['removed when it stops', { HostConfig: { AutoRemove: true } }],
    ['paused', { State: { Running: true, Paused: true } }],
    [
      'Swarm',
      {
        Config: {
          Image: 'postgres:17',
          Labels: { 'com.docker.swarm.service.id': 's' },
        },
      },
    ],
  ])('refuses a container that it cannot replace: %s', async (why, now) => {
    Object.assign(fake.state.container('db'), now);
    await expect(update()).rejects.toMatchObject({
      kind: 'conflict',
      message: expect.stringContaining(why) as string,
    });
  });

  it('refuses a container whose network others use', async () => {
    const { state } = fake;
    const rows = state.containerRows.bind(state);
    state.containerRows = (containers) =>
      rows(containers).map((row) =>
        row.Names[0] === '/web'
          ? {
              ...row,
              HostConfig: { NetworkMode: `container:${fakeId('db')}` },
            }
          : row,
      );
    await expect(update()).rejects.toMatchObject({
      kind: 'conflict',
      message: expect.stringContaining('web') as string,
    });
  });
});
