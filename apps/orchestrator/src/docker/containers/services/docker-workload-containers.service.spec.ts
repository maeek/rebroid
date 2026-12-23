import { Logger } from '@nestjs/common';
import { OperationDeadlineExceededError } from '../../../common/operation-deadline';
import {
  WorkloadContainerError,
  type WorkloadContainerAction,
} from '../../contracts/docker-workload-containers.port';
import { dockerResource } from '../../engine/utils/docker-mutation-queue';
import {
  openFakeEngine,
  randomContainerId,
} from '../../testing/fake-container-engine';
import { answerLimitMs } from '../utils/workload-container';
import { DockerContainerLifecycleService } from './docker-container-lifecycle.service';
import {
  DockerRebroidIdentityService,
  ownSurroundings,
} from './docker-rebroid-identity.service';
import { DockerWorkloadContainersService } from './docker-workload-containers.service';

const openWorld = async () => {
  const world = await openFakeEngine();
  jest.spyOn(Logger.prototype, 'warn').mockReturnValue();
  jest.spyOn(ownSurroundings, 'inContainer').mockReturnValue(false);
  jest.spyOn(ownSurroundings, 'mountInfo').mockReturnValue('');
  const lifecycle = new DockerContainerLifecycleService(world.engine);
  const containers = new DockerWorkloadContainersService(
    world.engine,
    lifecycle,
    new DockerRebroidIdentityService(world.engine, lifecycle, world.config),
  );
  const assertAllowed = jest.fn();
  return {
    ...world,
    port: containers,
    assertAllowed,
    change: (
      ref: { id: string; name: string },
      action: WorkloadContainerAction,
      signal?: AbortSignal,
    ) => containers.change(ref, action, { signal, assertAllowed }),
  };
};

const failure = (pending: Promise<unknown>) =>
  pending.then(
    () => 'nothing',
    (error: unknown) =>
      error instanceof WorkloadContainerError ? error.reason : error,
  );

describe('workload containers', () => {
  let world: Awaited<ReturnType<typeof openWorld>>;
  const refOf = (container: { Id: string; Name: string }) => ({
    id: container.Id,
    name: container.Name.slice(1),
  });

  beforeEach(async () => {
    world = await openWorld();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    world.close();
  });

  describe('finding them', () => {
    it('answers what a workflow needs to know', async () => {
      const { Id } = world.put({
        labels: { 'com.docker.compose.project': 'shop' },
        state: { Health: { Status: 'starting' } as never },
        host: { AutoRemove: true },
      });
      await expect(world.port.find('db')).resolves.toEqual({
        id: Id,
        name: 'db',
        image: 'postgres:17',
        composeProject: 'shop',
        state: 'running',
        health: 'starting',
        removedWhenOff: true,
      });
    });

    it.each([
      [{ Status: 'paused', Paused: true }, 'paused'],
      [{ Status: 'restarting', Restarting: true }, 'restarting'],
      [{ Status: 'exited', Running: false }, 'off'],
      [{ Status: 'created', Running: false }, 'off'],
      [{ Status: 'removing', Running: false }, 'other'],
    ])('reads the state of %j', async (state, expected) => {
      world.put({ state });
      await expect(world.port.find('db')).resolves.toMatchObject({
        state: expected,
        health: null,
      });
    });

    it('takes a name as a whole name, never as the start of an id', async () => {
      const { Id } = world.put({ name: 'web', id: 'db'.repeat(32) });
      world.put({ name: 'db-backup' });
      expect(Id.startsWith('db')).toBe(true);

      await expect(failure(world.port.find('db'))).resolves.toBe('not-found');
      await expect(failure(world.port.find('d.*'))).resolves.toBe('not-found');
    });

    it('is refused for a container of Rebroid, also one that joined it', async () => {
      const device = world.put({
        name: 'phone',
        labels: { 'com.rebroid.managed': 'true' },
      });
      world.put({
        name: 'spy',
        host: { NetworkMode: `container:${device.Id}` },
      });
      world.put({ name: 'orphan', host: { PidMode: 'container:gone' } });

      for (const name of ['phone', 'spy', 'orphan'])
        await expect(failure(world.port.find(name))).resolves.toBe('protected');
    });

    it('is refused for all while Rebroid does not know its own', async () => {
      world.put();
      jest.spyOn(ownSurroundings, 'inContainer').mockReturnValue(true);

      await expect(failure(world.port.find('db'))).resolves.toBe(
        'unidentified',
      );
      await expect(failure(world.port.list())).resolves.toBe('unidentified');
    });

    it('notices another container under the name, and another name', async () => {
      const first = refOf(world.put());
      world.put({ id: randomContainerId() });
      await expect(failure(world.port.read(first))).resolves.toBe('replaced');

      const second = refOf(world.put({ name: 'web' }));
      world.containers.find(({ Id }) => Id === second.id)!.Name = '/web-old';
      await expect(failure(world.port.read(second))).resolves.toBe('replaced');

      world.containers.length = 0;
      await expect(failure(world.port.read(second))).resolves.toBe('not-found');
    });

    it('says that the engine is away, unlike a container that is missing', async () => {
      const ref = refOf(world.put());
      world.close();
      await expect(failure(world.port.read(ref))).resolves.toBe('engine-away');
      await expect(failure(world.port.find('db'))).resolves.toBe('engine-away');
      await expect(failure(world.port.list())).resolves.toBe('engine-away');
    });

    it('stops looking when the caller leaves', async () => {
      world.on(/./, () => undefined);
      const caller = new AbortController();
      const pending = failure(world.port.find('db', caller.signal));
      // Even the caller's own time limit is not the engine's silence.
      const left = new OperationDeadlineExceededError();
      caller.abort(left);
      await expect(pending).resolves.toBe(left);
    });

    it('lists every container but those of Rebroid', async () => {
      const { Id } = world.put({ state: { Status: 'exited' } });
      world.put({ name: 'phone', labels: { 'com.rebroid.managed': 'true' } });
      world.put({ name: 'rebroid-display-sidecar', image: 'own:1' });
      world.put({ name: 'spy', host: { NetworkMode: 'container:phone' } });
      world.put({ name: 'friend', host: { NetworkMode: `container:${Id}` } });

      await expect(world.port.list()).resolves.toEqual([
        {
          id: Id,
          name: 'db',
          image: 'postgres:17',
          composeProject: null,
          state: 'off',
        },
        expect.objectContaining({ name: 'friend', state: 'running' }),
      ]);
    });
  });

  describe('switching them', () => {
    it.each([
      ['start', 'exited', 'start'],
      ['stop', 'running', 'stop'],
      ['restart', 'running', 'restart'],
      ['restart', 'exited', 'restart'],
      ['kill', 'running', 'kill?signal=SIGKILL'],
    ] as const)(
      'sends %s to a container that is %s, with its own stop time',
      async (action, status, sent) => {
        const { Id } = world.put({
          state: { Status: status, Running: status === 'running' },
          stopTimeout: 90,
        });
        await expect(
          world.change({ id: Id, name: 'db' }, action),
        ).resolves.toEqual({ changed: true });
        expect(world.changes()).toEqual([`POST /containers/${Id}/${sent}`]);
      },
    );

    it.each([
      ['start', 'running'],
      ['stop', 'exited'],
      ['kill', 'exited'],
    ] as const)('sends no %s when it is %s already', async (action, status) => {
      const ref = refOf(
        world.put({ state: { Status: status, Running: status === 'running' } }),
      );
      await expect(world.change(ref, action)).resolves.toEqual({
        changed: false,
      });
      expect(world.changes()).toEqual([]);
    });

    it('takes "already so" from the engine too', async () => {
      const ref = refOf(world.put());
      world.on(/stop$/, (_request, response) => response.writeHead(304).end());
      await expect(world.change(ref, 'stop')).resolves.toEqual({
        changed: false,
      });
    });

    it.each(['start', 'restart'] as const)(
      'refuses to %s a paused container',
      async (action) => {
        const ref = refOf(world.put({ state: { Paused: true } }));
        await expect(failure(world.change(ref, action))).resolves.toBe(
          'paused',
        );
        expect(world.changes()).toEqual([]);
      },
    );

    it.each([
      [
        'became protected',
        'protected',
        (id: string) =>
          world.put({ id, labels: { 'com.rebroid.managed': 'true' } }),
      ],
      [
        'was renamed',
        'replaced',
        () => Object.assign(world.containers[0], { Name: '/old' }),
      ],
      [
        'was created again',
        'replaced',
        () => world.put({ id: randomContainerId() }),
      ],
      ['was removed', 'not-found', () => (world.containers.length = 0)],
    ])(
      'checks at its turn: a container that %s meanwhile',
      async (_case, reason, happens) => {
        const ref = refOf(world.put());
        await world.port.read(ref);
        let release = () => undefined as void;
        const turn = world.engine.mutate(
          () => new Promise<void>((resolve) => (release = resolve)),
          'Another change',
          { resources: [dockerResource.container(ref.id)] },
        );
        const pending = failure(world.change(ref, 'stop'));
        await new Promise((resolve) => setTimeout(resolve, 20));
        happens(ref.id);
        release();
        await turn;

        await expect(pending).resolves.toBe(reason);
        expect(world.changes()).toEqual([]);
      },
    );

    it('asks whether it is allowed before it asks the engine anything', async () => {
      const ref = refOf(world.put());
      world.assertAllowed.mockImplementation(() => {
        throw new Error('Docker is off.');
      });
      await expect(world.change(ref, 'stop')).rejects.toThrow('Docker is off.');
      expect(world.calls).toEqual([]);
    });

    it('withdraws a change that waits, or that is still being checked', async () => {
      const ref = refOf(world.put());
      let release = () => undefined as void;
      const turn = world.engine.mutate(
        () => new Promise<void>((resolve) => (release = resolve)),
        'Another change',
        { resources: [dockerResource.container(ref.id)] },
      );
      const waiting = new AbortController();
      const withdrawn = failure(world.change(ref, 'stop', waiting.signal));
      waiting.abort('cancelled');
      await expect(withdrawn).resolves.toBe('cancelled');
      release();
      await turn;

      const checking = new AbortController();
      world.on(/GET .*\/json$/, (_request, response) => {
        checking.abort('cancelled');
        response.end(JSON.stringify(world.containers[0]));
      });
      await expect(
        failure(world.change(ref, 'stop', checking.signal)),
      ).resolves.toBe('cancelled');
      expect(world.changes()).toEqual([]);
    });

    it('waits for the answer to a change that was sent, and keeps the container until then', async () => {
      const ref = refOf(world.put());
      const caller = new AbortController();
      let answer = () => undefined as void;
      const asked = new Promise<void>((resolve) =>
        world.on(/stop$/, (_request, response) => {
          answer = () => void response.writeHead(204).end();
          resolve();
        }),
      );
      const stopped = world.change(ref, 'stop', caller.signal);
      await asked;
      caller.abort('cancelled');
      const next = world.change(ref, 'restart');
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(world.changes()).toHaveLength(1);

      answer();
      await expect(stopped).resolves.toEqual({ changed: true });
      await expect(next).resolves.toEqual({ changed: true });
    });

    it.each([
      [
        'the connection breaks',
        (_request: unknown, response: { destroy: () => void }) =>
          response.destroy(),
      ],
      [
        'a proxy lost the engine',
        (
          _request: unknown,
          response: { writeHead: (status: number) => { end: () => void } },
        ) => response.writeHead(504).end(),
      ],
    ])(
      'does not know what happened when %s, and sends nothing again',
      async (_case, handle) => {
        const ref = refOf(world.put());
        world.on(/restart$/, handle as never);
        await expect(failure(world.change(ref, 'restart'))).resolves.toBe(
          'uncertain',
        );
        expect(world.changes()).toHaveLength(1);
      },
    );

    it('knows that nothing happened when the engine was gone before', async () => {
      const ref = refOf(world.put());
      world.on(/GET .*\/json$/, (_request, response) =>
        response.end(JSON.stringify(world.containers[0]), () => world.close()),
      );
      await expect(failure(world.change(ref, 'restart'))).resolves.toBe(
        'engine-away',
      );
    });

    it('does not know what happened when the engine takes too long', async () => {
      const ref = refOf(world.put());
      world.on(/kill$/, () => undefined);
      const timeout = jest
        .spyOn(AbortSignal, 'timeout')
        .mockImplementation((ms) => {
          const expiry = new AbortController();
          setTimeout(() => expiry.abort(new Error('late')), ms / 1_000);
          return expiry.signal;
        });
      await expect(failure(world.change(ref, 'kill'))).resolves.toBe(
        'uncertain',
      );
      expect(timeout).toHaveBeenCalledWith(60_000);
      expect(world.changes()).toHaveLength(1);
    });

    it.each([
      [500, 'refused'],
      [409, 'refused'],
      [404, 'not-found'],
    ])('tells a refusal with status %s apart', async (status, reason) => {
      const ref = refOf(world.put());
      world.on(/stop$/, (_request, response) =>
        response
          .writeHead(status)
          .end(JSON.stringify({ message: 'driver failed at /var/lib/x' })),
      );
      await expect(world.change(ref, 'stop')).rejects.toMatchObject({
        reason,
        status,
        message: `Container operation ended with "${reason}".`,
      });
      expect(world.changes()).toHaveLength(1);
    });
  });

  it.each([
    [undefined, 40_000],
    [0, 30_000],
    [90, 120_000],
    [3_600, 600_000],
    [-1, 600_000],
  ])('waits for a stop time of %s seconds', (stopTimeout, expected) => {
    const inspect = world.put({ stopTimeout });
    expect(answerLimitMs(inspect, true)).toBe(expected);
    expect(answerLimitMs(inspect, false)).toBe(60_000);
  });
});
