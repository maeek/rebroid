import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { EngineError } from '../contracts/engine-error';
import { LOCAL_ENGINE_HOST } from '../contracts/engine-ports';
import {
  engineContract,
  fakeEngineGuard,
  fakeEnginePorts,
  fakeId,
  openFakeEngine,
  type FakeEngine,
} from '../testing';
import {
  localEnginePorts,
  type LocalEnginePortsOptions,
} from './local-engine-ports';

const hostId = LOCAL_ENGINE_HOST;
const ref = (id: string) => ({ hostId, id });
const anywhere = { ipv4Address: null, ipv6Address: null, aliases: [] };

const portsOf = (
  { engine }: FakeEngine,
  options: Partial<LocalEnginePortsOptions> = {},
) => localEnginePorts({ hostId, engine, guard: fakeEngineGuard, ...options });

engineContract('the ports of a local engine', async () => {
  const fake = await openFakeEngine();
  return { ...fake, hostId, ports: portsOf(fake) };
});

engineContract('the fake', () => ({ ...fakeEnginePorts(), hostId }));

describe(localEnginePorts.name, () => {
  let fake: FakeEngine;

  beforeEach(async () => {
    fake = await openFakeEngine();
  });

  afterEach(() => fake.close());

  it('asks the registry itself where an older Podman cannot', async () => {
    fake.on(/^GET \/distribution\//, (_request, response) =>
      response
        .writeHead(404, { 'Content-Type': 'application/json' })
        .end(
          '{"message":"Path /v1.41/distribution/web:1/json is not supported"}',
        ),
    );
    const digest = `sha256:${'d'.repeat(64)}`;
    const request = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        new Response(null, { headers: { 'docker-content-digest': digest } }),
      );
    await expect(
      portsOf(fake).images.registryDigest(hostId, 'web:1'),
    ).resolves.toBe(digest);
    request.mockRestore();
  });

  it('knows no other host and asks the engine nothing about it', async () => {
    const ports = portsOf(fake);
    const other = { hostId: 'other', id: 'db' };
    for (const action of [
      () => ports.containers.list('other'),
      () => ports.containers.inspect(other),
      () => ports.containers.stop(other),
      () => ports.containers.openLogs(other, { tail: 1, sinceSeconds: null }),
      () => ports.images.startPull('other', 'redis:8'),
      () => ports.images.pullProgress(other),
      () => ports.networks.detach(other, 'db'),
      () => ports.networks.connect(other, 'db', anywhere),
      () => ports.volumes.remove(other),
      () => ports.system.info('other'),
    ])
      await expect(action()).rejects.toMatchObject({ kind: 'not-found' });
    expect(fake.calls).toEqual([]);
  });

  it('acts on the full id it found, not on the name it was given', async () => {
    const ports = portsOf(fake);
    await ports.containers.start(ref('web'));
    await ports.containers.remove(ref('web'), { force: true });
    await ports.networks.detach(ref('lab'), 'db');
    await ports.networks.connect(ref('lab'), 'db', anywhere);
    await ports.networks.remove(ref('empty'));
    await ports.images.remove(ref('nginx:1'), { force: false });
    expect(fake.changes()).toEqual([
      `POST /containers/${fakeId('web')}/start`,
      `DELETE /containers/${fakeId('web')}`,
      `POST /networks/${fakeId('network lab')}/disconnect`,
      `POST /networks/${fakeId('network lab')}/connect`,
      `DELETE /networks/${fakeId('network empty')}`,
      `DELETE /images/sha256:${fakeId('nginx:1')}`,
    ]);
  });

  it('lists processes with the plain columns of a host with a small ps', async () => {
    const asked: (string | null)[] = [];
    fake.on(/\/top$/, ({ url }, response) => {
      const args = new URL(url ?? '/', 'http://engine').searchParams.get(
        'ps_args',
      );
      asked.push(args);
      response.writeHead(args ? 500 : 200, {
        'Content-Type': 'application/json',
      });
      response.end(
        JSON.stringify(
          args
            ? { message: 'ps: unrecognized option' }
            : { Titles: ['PID'], Processes: [['1']] },
        ),
      );
    });
    await expect(
      portsOf(fake).containers.processes(ref('db')),
    ).resolves.toEqual({ titles: ['PID'], processes: [['1']] });
    expect(asked).toEqual([expect.stringContaining('pcpu'), null]);
  });

  describe('the time to stop', () => {
    const secondsSent = async (
      id: string,
      stopTimeout?: number,
      action: 'stop' | 'restart' = 'stop',
    ) => {
      const { Config } = fake.state.container(id);
      Object.assign(Config, { StopTimeout: stopTimeout });
      let seconds: string | null = null;
      fake.on(new RegExp(`/${action}$`), ({ url }, response) => {
        seconds = new URL(url ?? '/', 'http://engine').searchParams.get('t');
        response.writeHead(204).end();
      });
      await portsOf(fake).containers[action](ref(id));
      return seconds;
    };

    it('is the container’s own, up to a minute', async () => {
      await expect(secondsSent('db')).resolves.toBe('10');
      await expect(secondsSent('db', 30)).resolves.toBe('30');
      await expect(secondsSent('db', 3_600)).resolves.toBe('60');
      await expect(secondsSent('db', -1)).resolves.toBe('60');
      await expect(secondsSent('db', 25, 'restart')).resolves.toBe('25');
    });

    it('is nothing for what Rebroid manages', async () => {
      await expect(secondsSent('machine', 30)).resolves.toBe('0');
    });
  });

  describe('the guard', () => {
    it('refuses with its own text and nothing is sent', async () => {
      const ports = portsOf(fake, {
        guard: {
          container: ({ Name }) => (Name === '/db' ? 'This is me.' : null),
          networkDetach: (network, container) =>
            `${container.Name} stays on ${network.Name}.`,
          labelled: () => null,
        },
      });
      const refusals = [
        [() => ports.containers.start(ref('db')), 'This is me.'],
        [() => ports.containers.stop(ref('db')), 'This is me.'],
        [
          () => ports.containers.remove(ref('db'), { force: true }),
          'This is me.',
        ],
        [() => ports.networks.detach(ref('lab'), 'db'), '/db stays on lab.'],
        [
          () => ports.networks.connect(ref('empty'), 'db', anywhere),
          'This is me.',
        ],
      ] as const;
      for (const [change, message] of refusals)
        await expect(change()).rejects.toMatchObject({
          kind: 'refused',
          message,
        });
      await expect(
        ports.containers.changeTarget(ref('db')),
      ).resolves.toMatchObject({ refusal: 'This is me.' });
      expect(fake.changes()).toEqual([]);
    });

    it('is asked about the labels of everything that changes', async () => {
      const ports = portsOf(fake);
      for (const change of [
        () => ports.containers.stop(ref('guarded')),
        () => ports.images.remove(ref('guarded:1'), { force: true }),
        () => ports.networks.remove(ref('guarded')),
        () => ports.networks.detach(ref('lab'), 'guarded'),
        () => ports.networks.connect(ref('empty'), 'guarded', anywhere),
        () => ports.networks.connect(ref('guarded'), 'web', anywhere),
        () => ports.volumes.remove(ref('guarded')),
      ])
        await expect(change()).rejects.toMatchObject({ kind: 'refused' });
      expect(fake.changes()).toEqual([]);
    });
  });

  describe('a container that joins a network', () => {
    it('never gets onto a managed network, even when no guard minds', async () => {
      const ports = portsOf(fake, {
        guard: { ...fakeEngineGuard, labelled: () => null },
      });
      await expect(
        ports.networks.connect(ref('guarded'), 'web', anywhere),
      ).rejects.toMatchObject({ kind: 'refused' });
      expect(fake.changes()).toEqual([]);
    });

    it('is told when its address is taken', async () => {
      const { networks } = portsOf(fake);
      const chosen = { ...anywhere, ipv4Address: '172.20.0.9' };
      await networks.connect(ref('empty'), 'db', chosen);
      await expect(
        networks.connect(ref('empty'), 'machine', chosen),
      ).rejects.toMatchObject({
        kind: 'conflict',
        message: 'This address is already in use on empty. Choose another one.',
      });
    });

    it('hears nothing of what the engine says about any other refusal', async () => {
      fake.on(/\/connect$/, (_request, response) => {
        response.writeHead(403, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ message: 'driver detail /var/run' }));
      });
      await expect(
        portsOf(fake).networks.connect(ref('empty'), 'web', anywhere),
      ).rejects.toMatchObject({
        kind: 'conflict',
        message: 'Docker refused to attach web to empty.',
      });
    });
  });

  describe('a removal the engine is still working on', () => {
    const inProgress = () => {
      let refusals = 1;
      const id = fakeId('db');
      fake.on(/^DELETE \/containers\//, (_request, response) => {
        const status = refusals > 0 ? 409 : 204;
        refusals -= 1;
        response.writeHead(status, { 'Content-Type': 'application/json' });
        response.end(
          status === 204
            ? undefined
            : JSON.stringify({
                message: `removal of container ${id} is already in progress`,
              }),
        );
      });
    };

    it('is a conflict and sent once', async () => {
      inProgress();
      await expect(
        portsOf(fake).containers.remove(ref('db'), { force: true }),
      ).rejects.toMatchObject({ kind: 'conflict' });
      expect(fake.changes()).toHaveLength(1);
    });

    it('is sent again when that was asked for and forced', async () => {
      inProgress();
      const { containers } = portsOf(fake, { retryRemoval: true });
      await containers.remove(ref('db'), { force: true });
      expect(fake.changes()).toHaveLength(2);
    });

    it('is not sent again without force', async () => {
      inProgress();
      const { containers } = portsOf(fake, { retryRemoval: true });
      await expect(
        containers.remove(ref('db'), { force: false }),
      ).rejects.toMatchObject({ kind: 'conflict' });
      expect(fake.changes()).toHaveLength(1);
    });
  });

  describe('the lists', () => {
    it('are read from the engine every time without an inventory', async () => {
      const { networks } = portsOf(fake);
      await networks.list(hostId);
      await networks.list(hostId);
      expect(fake.calls).toEqual(['GET /networks', 'GET /networks']);
    });

    it('come from the inventory when there is one', async () => {
      const inventory = {
        listContainers: vi.fn(async () => []),
        listImages: vi.fn(async () => []),
        listNetworks: vi.fn(async () => []),
        listVolumes: vi.fn(async () => []),
      };
      const ports = portsOf(fake, { inventory });
      for (const list of [
        ports.containers.list,
        ports.images.list,
        ports.networks.list,
        ports.volumes.list,
      ])
        await expect(list(hostId)).resolves.toEqual([]);
      for (const load of Object.values(inventory))
        expect(load).toHaveBeenCalledTimes(1);
      expect(fake.calls).toEqual([]);
    });
  });

  describe('what a container uses', () => {
    it('is measured by the engine once, then against the last sample', async () => {
      const clock = vi.spyOn(performance, 'now').mockReturnValue(1_000);
      const oneShot: boolean[] = [];
      const total = [100, 300, 400];
      const system = [500, 1_000, 2_000];
      fake.on(/\/stats$/, (request, response) => {
        oneShot.push(/one-shot=(true|1)/.test(request.url ?? ''));
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(
          JSON.stringify({
            cpu_stats: {
              cpu_usage: { total_usage: total.shift() },
              system_cpu_usage: system.shift(),
            },
            precpu_stats: { cpu_usage: {} },
          }),
        );
      });
      try {
        const { containers } = portsOf(fake);
        const db = ref(fakeId('db'));
        await Promise.all([containers.stats(db), containers.stats(db)]);
        await containers.stats(db);
        expect(oneShot).toEqual([false]);

        clock.mockReturnValue(7_000);
        await expect(containers.stats(db)).resolves.toMatchObject({
          cpuUsagePercent: 40,
        });
        // A baseline older than a minute would average over too long a window.
        clock.mockReturnValue(70_000);
        await containers.stats(db);
        expect(oneShot).toEqual([false, true, false]);
      } finally {
        clock.mockRestore();
      }
    });

    it('is not kept for a name, which another container may take', async () => {
      const { containers } = portsOf(fake);
      await containers.stats(ref('db'));
      await containers.stats(ref('db'));
      expect(fake.calls).toHaveLength(2);
    });
  });

  it('keeps the text of the engine out of a failure and in its cause', async () => {
    fake.on(/^POST /, (_request, response) => {
      response.writeHead(500, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ message: 'open /etc/secret: denied' }));
    });
    const error = await portsOf(fake)
      .containers.start(ref('web'))
      .catch((reason: unknown) => reason);
    expect(error).toMatchObject({ kind: 'failed' });
    expect((error as Error).message).not.toContain('secret');
    expect((error as Error).cause).toMatchObject({ statusCode: 500 });
  });

  it('says that a change whose answer was lost may have run, and sends it once', async () => {
    fake.on(/^POST /, (request) => request.socket.destroy());
    await expect(
      portsOf(fake).containers.start(ref('web')),
    ).rejects.toMatchObject({ kind: 'connection-lost' });
    expect(fake.changes()).toHaveLength(1);
  });

  it('is unavailable when the engine cannot be reached', async () => {
    fake.close();
    const error = await portsOf(fake)
      .containers.stop(ref('db'))
      .catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(EngineError);
    expect(error).toMatchObject({
      kind: 'unavailable',
      message: 'The container engine is unavailable.',
    });
  });

  it('sends nothing for a caller that gave up, and answers with its reason', async () => {
    const reason = new Error('Closed the page.');
    const signal = AbortSignal.abort(reason);
    const ports = portsOf(fake);
    await expect(ports.containers.list(hostId, signal)).rejects.toBe(reason);
    await expect(ports.containers.stop(ref('db'), signal)).rejects.toBe(reason);
    await expect(
      ports.images.startPull(hostId, 'redis:8', signal),
    ).rejects.toBe(reason);
    expect(fake.calls).toEqual([]);
  });

  describe('an open log', () => {
    const openEndless = () => {
      const closed = new Promise<void>((resolve) => {
        fake.on(/\/logs$/, (_request, response) => {
          response.once('close', resolve);
          response.write('line\n');
        });
      });
      return closed;
    };

    it('is closed at the engine when its reader leaves', async () => {
      const closed = openEndless();
      const { stream } = await portsOf(fake).containers.openLogs(ref('db'), {
        tail: 10,
        sinceSeconds: 60,
      });
      stream.destroy();
      await closed;
    });

    it('ends when the caller gives up', async () => {
      const closed = openEndless();
      const reason = new Error('Closed the page.');
      const caller = new AbortController();
      const { stream } = await portsOf(fake).containers.openLogs(
        ref('db'),
        { tail: 10, sinceSeconds: null },
        caller.signal,
      );
      const failed = new Promise((resolve) => stream.once('error', resolve));
      caller.abort(reason);
      await expect(failed).resolves.toBe(reason);
      await closed;
    });
  });
});
