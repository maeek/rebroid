import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { defaultDockerCleanUpSettings } from '@rebroid/core/contracts/docker-values';
import { OperationDeadlineExceededError } from '../../../common/operation-deadline';
import {
  WorkloadContainerError,
  type WorkloadContainerAction,
} from '../../contracts/docker-workload-containers.port';
import { dockerResource } from '../../engine/utils/docker-mutation-queue';
import {
  outputFrame,
  randomContainerId,
} from '../../testing/fake-container-engine';
import { openWorkloadContainers } from '../../testing/workload-containers';
import { DockerPlatformPruneService } from '../../prune/services/docker-platform-prune.service';
import { answerLimitMs } from '../utils/workload-container';
import { DockerContainerLifecycleService } from './docker-container-lifecycle.service';
import { ownSurroundings } from './docker-rebroid-identity.service';

const openWorld = async () => {
  const world = await openWorkloadContainers();
  vi.spyOn(Logger.prototype, 'warn').mockReturnValue();
  const assertAllowed = vi.fn();
  return {
    ...world,
    assertAllowed,
    change: (
      ref: { id: string; name: string },
      action: WorkloadContainerAction,
      signal?: AbortSignal,
    ) => world.port.change(ref, action, { signal, assertAllowed }),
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
    vi.restoreAllMocks();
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
      vi.spyOn(ownSurroundings, 'inContainer').mockReturnValue(true);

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
      await expect(failure(world.port.read(second))).resolves.toBe('renamed');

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

    it('gives up on the list before the web app stops waiting for it', async () => {
      world.on(/./, () => undefined);
      // The metrics compare two hrtimes on a real timer. One faked and one real
      // are the uptime of the machine apart, and hold up a later test for minutes.
      vi.useFakeTimers();
      const pending = failure(world.port.list());
      await vi.advanceTimersByTimeAsync(9_000);
      vi.useRealTimers();
      await expect(
        Promise.race([pending, Promise.resolve('waits on')]),
      ).resolves.toBe('engine-away');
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
        },
        expect.objectContaining({ name: 'friend' }),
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

    it.each([
      ['pause', { Status: 'running' }, 'pause'],
      ['unpause', { Status: 'paused', Paused: true }, 'unpause'],
    ] as const)('sends %s once', async (action, state, sent) => {
      const container = world.put({ state: { Running: true, ...state } });
      const ref = refOf(container);
      await expect(world.change(ref, action)).resolves.toEqual({
        changed: true,
      });
      // The second one finds the container as the first one left it.
      await expect(world.change(ref, action)).resolves.toEqual({
        changed: false,
      });
      expect(world.changes()).toEqual([`POST /containers/${ref.id}/${sent}`]);
    });

    it.each(['pause', 'unpause'] as const)(
      'does not take a container that is off as done with %s',
      async (action) => {
        const ref = refOf(
          world.put({ state: { Status: 'exited', Running: false } }),
        );
        await expect(failure(world.change(ref, action))).resolves.toBe(
          'not-running',
        );
        expect(world.changes()).toEqual([]);
      },
    );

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
        'renamed',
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

    describe('while a slow one is not answered', () => {
      /** Sends a change whose answer the test gives. */
      const slow = async (
        ref: { id: string; name: string },
        action: 'stop' | 'restart',
      ) => {
        let answer = () => undefined as void;
        const asked = new Promise<void>((resolve) =>
          world.on(
            new RegExp(`/${ref.id}/${action}$`),
            (_request, response) => {
              answer = () => void response.writeHead(204).end();
              resolve();
            },
          ),
        );
        const changed = world.change(ref, action);
        await asked;
        return { changed, answer: () => answer() };
      };

      it('lets devices start, also with a prune waiting behind it', async () => {
        const deleted = vi.fn();
        world.on(/^GET \/images\/json$/, (_request, response) =>
          response.end(JSON.stringify([{ Id: 'layer' }])),
        );
        world.on(/^GET \/images\/layer\/json$/, (_request, response) =>
          response.end(JSON.stringify({ Id: 'layer' })),
        );
        world.on(/^DELETE \/images\/layer$/, (_request, response) => {
          deleted();
          response.end('[]');
        });
        const lifecycle = new DockerContainerLifecycleService(world.engine);
        const phone = world.put({ name: 'phone', state: { Running: false } });
        const stops = await Promise.all(
          Array.from({ length: 9 }, (_, index) =>
            slow(refOf(world.put({ name: `db${index}` })), 'stop'),
          ),
        );
        const pruned = new DockerPlatformPruneService(
          world.engine,
          {} as never,
          new ConfigService(),
          { current: () => defaultDockerCleanUpSettings } as never,
          [],
        ).pruneImages();
        await lifecycle.startContainer(phone.Id);
        expect(world.changes().at(-1)).toBe(
          `POST /containers/${phone.Id}/start`,
        );
        expect(deleted).not.toHaveBeenCalled();

        for (const { answer } of stops) answer();
        await Promise.all([pruned, ...stops.map(({ changed }) => changed)]);
        expect(deleted).toHaveBeenCalledTimes(1);
      });

      it('forces a container off that does not stop', async () => {
        const ref = refOf(world.put());
        const stop = await slow(ref, 'stop');
        await expect(world.change(ref, 'kill')).resolves.toEqual({
          changed: true,
        });
        stop.answer();
        await stop.changed;
      });

      it('lets the Docker pages stop it at once', async () => {
        const ref = refOf(world.put());
        const restart = await slow(ref, 'restart');
        const next = world.change(ref, 'start');
        await new DockerContainerLifecycleService(world.engine).stopContainer(
          ref.id,
        );
        expect(world.changes()).toHaveLength(2);
        restart.answer();
        await Promise.all([restart.changed, next]);
      });

      it('forces off what a restart starts after the kill', async () => {
        const ref = refOf(world.put());
        const restart = await slow(ref, 'restart');
        const killed = world.change(ref, 'kill');
        while (world.changes().length < 2)
          await new Promise((resolve) => setImmediate(resolve));
        await new Promise((resolve) => setTimeout(resolve, 20));
        Object.assign(world.containers[0].State, {
          Running: true,
          Status: 'running',
        });
        restart.answer();
        await expect(killed).resolves.toEqual({ changed: true });
        expect(world.containers[0].State.Running).toBe(false);
        expect(world.changes()).toHaveLength(3);
      });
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
      const timeout = vi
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

  describe('reading their log', () => {
    const at = '2026-01-02T03:04:05.000000000Z';
    const line = (text: string, stream: 'stdout' | 'stderr' = 'stdout') =>
      outputFrame(stream, `${at} ${text}\n`);

    it('gives the newest lines without their time, also of one that is off', async () => {
      const ref = refOf(
        world.put({ state: { Status: 'exited', Running: false } }),
      );
      world.log.push(line('ready'), line('no space left', 'stderr'));
      await expect(world.port.readLogs(ref, { tail: 20 })).resolves.toEqual([
        'ready',
        'no space left',
      ]);
      expect(world.calls.at(-1)).toContain('tail=20');
      expect(world.changes()).toEqual([]);
    });

    it('leaves out the oldest lines of a log that is too long', async () => {
      const ref = refOf(world.put());
      world.log.push(
        line('oldest'),
        ...Array.from({ length: 8 }, () => line('x'.repeat(10_000))),
        line('newest'),
      );
      const lines = await world.port.readLogs(ref, { tail: 100 });
      expect(lines.at(-1)).toBe('newest');
      expect(lines).not.toContain('oldest');
      expect(Buffer.byteLength(lines.join('\n'))).toBeLessThanOrEqual(65_536);
    });

    it.each([
      ['protected', { labels: { 'com.rebroid.managed': 'true' } }],
      ['replaced', { id: randomContainerId() }],
    ])('reads nothing of a container that is %s', async (reason, fields) => {
      const ref = refOf(world.put());
      world.put({ id: ref.id, ...fields });
      await expect(
        failure(world.port.readLogs(ref, { tail: 1 })),
      ).resolves.toBe(reason);
      expect(world.calls.some((call) => call.includes('/logs'))).toBe(false);
    });

    it('stops when the run is canceled', async () => {
      const ref = refOf(world.put());
      const canceled = new AbortController();
      world.on(/logs$/, (_request, response) => {
        response.writeHead(200);
        response.flushHeaders();
        canceled.abort(new Error('canceled'));
      });
      await expect(
        world.port.readLogs(ref, { tail: 1, signal: canceled.signal }),
      ).rejects.toThrow('canceled');
    });
  });

  describe('running commands in them', () => {
    const run = (
      command: string[] = ['true'],
      options: { signal?: AbortSignal; timeoutMs?: number } = {},
    ) =>
      world.port.run(
        refOf(world.containers[0]),
        { command },
        {
          timeoutMs: 5_000,
          assertAllowed: world.assertAllowed,
          ...options,
        },
      );
    const never = () => undefined;
    /** Waits until the engine was asked for something. */
    const asked = async (call: RegExp) => {
      while (!world.calls.some((made) => call.test(made)))
        await new Promise((resolve) => setImmediate(resolve));
    };

    beforeEach(() => {
      world.put();
    });

    it('passes the arguments on as they are, with no rights and no input', async () => {
      const command = [
        'sh',
        '-c',
        'echo "$(id)"; rm -rf "$1"',
        '',
        'a  b',
        '$X',
      ];
      await world.port.run(
        refOf(world.containers[0]),
        { command, user: '1000:users', workingDirectory: '/srv/a b' },
        { timeoutMs: 5_000, assertAllowed: world.assertAllowed },
      );
      await run();
      const plain = {
        Cmd: ['true'],
        AttachStdin: false,
        AttachStdout: true,
        AttachStderr: true,
        Tty: false,
        Privileged: false,
      };
      expect(world.commands).toEqual([
        { ...plain, Cmd: command, User: '1000:users', WorkingDir: '/srv/a b' },
        plain,
      ]);
    });

    it.each([0, 3])(
      'answers the exit code %s with both outputs',
      async (exitCode) => {
        world.program.exitCode = exitCode;
        const frames = Buffer.concat([
          outputFrame('stdout', 'zażółć\n'),
          outputFrame('stderr', 'warning'),
          outputFrame('stdout', 'done'),
        ]);
        // Neither a frame nor a character has to arrive in one piece.
        world.program.prints = [...frames].map((byte) => Buffer.from([byte]));

        await expect(run()).resolves.toEqual({
          exitCode,
          stdout: 'zażółć\ndone',
          stderr: 'warning',
          outputTruncated: false,
          outputIsText: true,
        });
      },
    );

    it('keeps only the newest part of a long output, cut at a character', async () => {
      const line = 'ż'.repeat(500);
      world.program.prints = [
        ...Array.from({ length: 1_000 }, () => outputFrame('stdout', line)),
        outputFrame('stdout', 'x'),
        outputFrame('stderr', 'e'.repeat(100_000)),
      ];
      const { stdout, stderr, ...rest } = await run();
      expect(rest).toEqual({
        exitCode: 0,
        outputTruncated: true,
        outputIsText: true,
      });
      // One byte short of the limit, because the cut went through a character.
      expect(Buffer.byteLength(stdout)).toBe(16 * 1024 - 1);
      expect(stdout).toMatch(/^ż+x$/);
      expect(stderr).toBe('e'.repeat(16 * 1024));
    });

    it.each([
      ['a NUL byte', Buffer.from('a\0b')],
      ['bytes that are not UTF-8', Buffer.from([0x61, 0xff, 0x62])],
    ])('answers no output with %s in it', async (_case, bytes) => {
      world.program.prints = [
        outputFrame('stderr', bytes),
        outputFrame('stdout', 'fine'),
      ];
      await expect(run()).resolves.toMatchObject({
        exitCode: 0,
        stdout: '',
        stderr: '',
        outputIsText: false,
      });
    });

    it('does not take a missing exit code for success', async () => {
      world.program.exitCode = null;
      await expect(failure(run())).resolves.toBe('uncertain');
      const looks = world.calls.filter((call) => call.startsWith('GET /exec/'));
      expect(looks).toHaveLength(5);
      expect(world.changes()).toHaveLength(2);
    });

    it('ends the waiting at the time limit', async () => {
      Object.assign(world.program, {
        prints: [outputFrame('stdout', 'working')],
        ends: false,
      });
      await expect(
        failure(run(['sleep', '9'], { timeoutMs: 50 })),
      ).resolves.toBe('timeout');
    });

    it.each([
      ['before the command is created', /GET .*\/json/, 0],
      ['while it is created', /\/exec$/, 1],
      ['while it starts', /\/start$/, 2],
    ])(
      'stops at once when it is cancelled %s',
      async (_case, call, changes) => {
        world.on(call, never);
        const caller = new AbortController();
        const pending = failure(run(['sleep', '9'], { signal: caller.signal }));
        await asked(call);
        caller.abort('cancelled');
        await expect(pending).resolves.toBe('cancelled');
        expect(world.changes()).toHaveLength(changes);
      },
    );

    it('stops at once when it is cancelled while it runs', async () => {
      world.program.ends = false;
      const caller = new AbortController();
      const pending = failure(run(['sleep', '9'], { signal: caller.signal }));
      await asked(/\/start$/);
      await new Promise((resolve) => setTimeout(resolve, 20));
      caller.abort('cancelled');
      await expect(pending).resolves.toBe('cancelled');
    });

    it('starts nothing that is no longer allowed once it was created', async () => {
      world.assertAllowed
        .mockImplementationOnce(() => undefined)
        .mockImplementation(() => {
          throw new Error('Docker is off.');
        });
      await expect(run()).rejects.toThrow('Docker is off.');
      expect(world.changes()).toHaveLength(1);
    });

    it.each([
      ['create', /\/exec$/, 'engine-away', 1],
      ['start', /\/start$/, 'uncertain', 2],
    ])('does not repeat a lost %s', async (_step, call, reason, changes) => {
      world.on(call, (_request, response) => response.destroy());
      await expect(failure(run())).resolves.toBe(reason);
      expect(world.changes()).toHaveLength(changes);
    });

    it('does not know how a command ended when its output breaks off', async () => {
      world.on(/\/start$/, (_request, response) => {
        response.writeHead(200, { 'Content-Length': 100 });
        response.write(outputFrame('stdout', 'half'));
        setTimeout(() => response.destroy(), 20);
      });
      await expect(failure(run())).resolves.toBe('uncertain');
    });

    it.each([
      ['a container that stopped meanwhile', /\/exec$/, 409, 'not-running'],
      ['a program that is not there', /\/start$/, 400, 'refused'],
    ])('tells %s apart', async (_case, call, status, reason) => {
      world.on(call, (_request, response) =>
        response.writeHead(status).end('{"message":"no"}'),
      );
      await expect(run()).rejects.toMatchObject({ reason, status });
    });

    it.each([
      [{ state: { Running: false, Status: 'exited' } }, 'not-running'],
      [{ state: { Paused: true } }, 'paused'],
      [{ host: { Privileged: true } }, 'host-access'],
      [{ labels: { 'com.rebroid.managed': 'true' } }, 'protected'],
    ])('refuses %j', async (fields, reason) => {
      world.put(fields);
      await expect(failure(run())).resolves.toBe(reason);
      expect(world.changes()).toEqual([]);
    });

    it('refuses the container that holds the socket of this engine', async () => {
      world.put({
        mounts: [{ Type: 'bind', Source: world.socketPath }],
      });
      await expect(failure(run())).resolves.toBe('host-access');
    });

    it('runs sixteen at once, and a place is free again when one ends', async () => {
      world.program.ends = false;
      const caller = new AbortController();
      const running = Array.from({ length: 16 }, () =>
        failure(run(['sleep', '9'], { signal: caller.signal })),
      );
      await expect(failure(run())).resolves.toBe('too-many');

      caller.abort('cancelled');
      await Promise.all(running);
      world.program.ends = true;
      await expect(run()).resolves.toMatchObject({ exitCode: 0 });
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
