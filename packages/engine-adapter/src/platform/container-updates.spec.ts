import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { setTimeout as delay } from 'node:timers/promises';
import { LOCAL_ENGINE_HOST } from '../contracts/engine-ports';
import {
  fakeContainer,
  fakeEngineGuard,
  fakeId,
  fakeImage,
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
      updateChecks: { pollMs: 2, steadyMs: 6, healthyWithinMs: 40, retryMs: 1 },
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

  it.each([
    ['network', 'NetworkMode', fakeId('db')],
    ['processes', 'PidMode', 'db'],
    ['shared memory', 'IpcMode', fakeId('db')],
  ])(
    'refuses a container whose %s others use',
    async (_what, mode, reference) => {
      Object.assign(fake.state.container('web').HostConfig, {
        [mode]: `container:${reference}`,
      });
      await expect(update()).rejects.toMatchObject({
        kind: 'conflict',
        message: expect.stringContaining('web') as string,
      });
      expect(fake.changes()).toEqual([]);
    },
  );

  const always = { Name: 'always' };

  it('puts no variable into an address, which engines and proxies log', async () => {
    fake.state.container('db').Config.Env = ['PASSWORD=open-sesame'];
    await expect(update()).resolves.toMatchObject({ phase: 'updated' });
    expect(fake.state.container('db').Config.Env).toEqual([
      'PASSWORD=open-sesame',
    ]);
    expect(fake.addresses.join()).not.toContain('sesame');
  });

  it('starts the old one also when the new one cannot be removed', async () => {
    const { state } = fake;
    const remove = state.removeContainer.bind(state);
    state.removeContainer = (reference, ...rest) => {
      if (state.container(reference).Id !== fakeId('db')) throw new Error('no');
      remove(reference, ...rest);
    };
    state.container('db').HostConfig.RestartPolicy = always;
    whenStarted((container) =>
      Object.assign(container, {
        State: { Running: true, Health: { Status: 'unhealthy' } },
      }),
    );
    const { phase, message } = await update();
    expect(phase).toBe('restored');
    const name = /It is called (db-update-[0-9a-f]{8})\.$/.exec(message ?? '');
    expect(state.container(name?.[1] ?? '')).toMatchObject({
      State: { Running: false },
      HostConfig: { RestartPolicy: { Name: 'no' } },
    });
    expect(state.container('db')).toMatchObject({
      Id: fakeId('db'),
      State: { Running: true },
    });
  });

  it('refuses an image for another kind of processor', async () => {
    const { state } = fake;
    Object.assign(state.image(oldImage), {
      Os: 'linux',
      Architecture: 'arm64',
    });
    fake.on(/^POST \/images\/create$/, (_request, response) => {
      const image = fakeImage('postgres:17');
      state.images.push(
        Object.assign(image, { Os: 'linux', Architecture: 'amd64' }),
      );
      response.end('{"status":"done"}\n');
    });
    await expect(update()).resolves.toMatchObject({
      phase: 'failed',
      message: expect.stringContaining('linux/arm64') as string,
    });
    expectOldOneBack();
  });

  it('is not left in the middle when the process ends', async () => {
    const ports = portsOf();
    const stop = fake.state.stop.bind(fake.state);
    let drained = false;
    let draining: Promise<void> | undefined;
    fake.state.stop = (reference) => {
      stop(reference);
      draining ??= fake.engine.drain(5_000).then(() => void (drained = true));
    };
    const { id } = await ports.startUpdate({ hostId, id: 'db' });
    while (!draining) await delay(1);
    expect(drained).toBe(false);
    await draining;
    expect(fake.state.container('db')).toMatchObject({
      Image: newImage,
      State: { Running: true },
    });
    await expect(ports.updateProgress({ hostId, id })).resolves.toMatchObject({
      phase: 'updated',
    });
    await expect(ports.startUpdate({ hostId, id: 'web' })).rejects.toThrow(
      'Rebroid is stopping on this host',
    );
  });
});
