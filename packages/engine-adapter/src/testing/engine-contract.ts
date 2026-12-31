import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { setTimeout as delay } from 'node:timers/promises';
import { EngineError, type EngineErrorKind } from '../contracts/engine-error';
import type { EnginePorts, EngineRef } from '../contracts/engine-ports';
import { DockerLogEntryDecoder } from '../logs/docker-log-stream';
import {
  fakeId,
  guardedRefusal,
  type FakeEngineState,
} from './fake-engine-state';

/** What a binding hands the suite, new for every test. */
export interface EngineContractWorld {
  /** Of an engine with `seededEngineState`, guarded by `fakeEngineGuard`. */
  ports: EnginePorts;
  hostId: string;
  /** How the logs of this host arrive. Default `local`. */
  transport?: 'local' | 'agent';
  /** What the engine has, to see what a change did. */
  state: FakeEngineState;
  close?: () => unknown;
}

const postgres = `sha256:${fakeId('postgres:17')}`;
const nginx = `sha256:${fakeId('nginx:1')}`;
const lab = fakeId('network lab');

/**
 * The contract of `EnginePorts`: the plain data every method answers with, what
 * a change does to the engine, and the kind of every refusal. It runs on the
 * ports of a local engine, on the same ports behind an agent's link and on the
 * fake, so none of them can drift from the others.
 */
export const engineContract = (
  name: string,
  open: () => EngineContractWorld | Promise<EngineContractWorld>,
) => {
  describe(`engine contract: ${name}`, () => {
    let world: EngineContractWorld;

    beforeEach(async () => {
      world = await open();
    });

    afterEach(async () => {
      await world.close?.();
    });

    const ref = (id: string): EngineRef => ({ hostId: world.hostId, id });

    const failsAs = async (action: Promise<unknown>, kind: EngineErrorKind) => {
      const error: unknown = await action.then(
        () => null,
        (reason: unknown) => reason,
      );
      expect(error).toBeInstanceOf(EngineError);
      expect(error).toMatchObject({ kind });
      return error as EngineError;
    };

    const refused = async (action: Promise<unknown>) =>
      expect((await failsAs(action, 'refused')).message).toBe(guardedRefusal);

    describe('containers', () => {
      it('lists every container as plain data', async () => {
        const rows = await world.ports.containers.list(world.hostId);
        expect(rows.map(({ names }) => names[0])).toEqual([
          'db',
          'web',
          'machine',
          'guarded',
        ]);
        expect(rows[0]).toMatchObject({
          id: fakeId('db'),
          image: 'postgres:17',
          imageId: postgres,
          state: 'running',
          managed: false,
          kind: null,
          networks: ['lab'],
          ports: [
            {
              privatePort: 5432,
              publicPort: 15432,
              type: 'tcp',
              ip: '127.0.0.1',
            },
          ],
        });
        expect(rows[2]).toMatchObject({
          managed: true,
          kind: 'lab-machine',
          applicationId: 'm1',
        });
      });

      it('inspects a container by name, with what the engine says', async () => {
        const { container, inspect } = await world.ports.containers.inspect(
          ref('db'),
        );
        expect(container).toMatchObject({ id: fakeId('db'), names: ['db'] });
        expect(inspect).toMatchObject({
          Id: fakeId('db'),
          Config: { Image: 'postgres:17' },
        });
      });

      it('sums up a container with its start', async () => {
        const summary = await world.ports.containers.summary(ref(fakeId('db')));
        expect(summary.container.names).toEqual(['db']);
        expect(summary.startedAt).toBe('2026-01-01T00:00:00.000Z');
      });

      it('says which container a change would change', async () => {
        const { changeTarget } = world.ports.containers;
        await expect(changeTarget(ref('db'))).resolves.toEqual({
          id: fakeId('db'),
          kind: null,
          applicationId: null,
          refusal: null,
        });
        await expect(changeTarget(ref('machine'))).resolves.toEqual({
          id: fakeId('machine'),
          kind: 'lab-machine',
          applicationId: 'm1',
          refusal: null,
        });
        await expect(changeTarget(ref('guarded'))).resolves.toMatchObject({
          refusal: guardedRefusal,
        });
      });

      it('samples what a container uses', async () => {
        await expect(
          world.ports.containers.stats(ref('db')),
        ).resolves.toMatchObject({
          cpuUsagePercent: 20,
          memoryUsageBytes: 4_000,
          memoryLimitBytes: 10_000,
          networkRxBytes: 7,
          networkTxBytes: 9,
        });
      });

      it('measures the running containers together', async () => {
        const rows = await world.ports.containers.usage(world.hostId);
        expect(rows.find(({ id }) => id === fakeId('db'))).toMatchObject({
          cpuUsagePercent: 20,
          memoryUsageBytes: 4_000,
          blockReadBytes: 13,
          blockWrittenBytes: 17,
        });
        expect(rows.map(({ id }) => id)).not.toContain(fakeId('web'));
      });

      it('lists the processes of a container that runs', async () => {
        const { processes } = world.ports.containers;
        await expect(processes(ref('db'))).resolves.toEqual({
          titles: ['PID', 'USER', 'COMMAND'],
          processes: [['42', 'postgres', 'serve --all']],
        });
        await failsAs(processes(ref('web')), 'conflict');
      });

      it('streams the newest lines of a log and ends', async () => {
        const { stream, transport } = await world.ports.containers.openLogs(
          ref('db'),
          { tail: 2, sinceSeconds: null },
        );
        const decoder = new DockerLogEntryDecoder(true);
        const entries = [];
        for await (const chunk of stream as AsyncIterable<Buffer>)
          entries.push(...decoder.push(chunk));
        entries.push(...decoder.end());
        expect(entries.map(({ text }) => text.trimEnd())).toEqual([
          'second',
          'third',
        ]);
        expect(transport).toBe(world.transport ?? 'local');
      });

      it('starts and stops a container, and does so again without a failure', async () => {
        const { start, stop } = world.ports.containers;
        const running = () => world.state.container('web').State.Running;
        await start(ref('web'));
        expect(running()).toBe(true);
        await start(ref('web'));
        await stop(ref('web'));
        expect(running()).toBe(false);
        await stop(ref('web'));
      });

      it('restarts a container, also one that is off', async () => {
        const { restart } = world.ports.containers;
        const { State } = world.state.container('web');
        await restart(ref('web'));
        expect(State.Running).toBe(true);
        await restart(ref('web'));
        expect(State.Running).toBe(true);
      });

      it('kills only a container that runs', async () => {
        const { kill } = world.ports.containers;
        await kill(ref('db'));
        expect(world.state.container('db').State.Running).toBe(false);
        await failsAs(kill(ref('db')), 'conflict');
      });

      it('pauses and resumes a container, and does so again without a failure', async () => {
        const { pause, unpause, restart } = world.ports.containers;
        const paused = () => world.state.container('db').State.Paused;
        await pause(ref('db'));
        await pause(ref('db'));
        expect(paused()).toBe(true);
        await failsAs(restart(ref('db')), 'conflict');
        await unpause(ref('db'));
        await unpause(ref('db'));
        expect(paused()).toBe(false);
        await failsAs(pause(ref('web')), 'conflict');
      });

      it('renames a container to a name that is free', async () => {
        const { rename } = world.ports.containers;
        await rename(ref('web'), 'shop');
        expect(world.state.container('shop').Id).toBe(fakeId('web'));
        await failsAs(rename(ref('shop'), 'db'), 'conflict');
      });

      it('removes a running container only by force', async () => {
        const { remove } = world.ports.containers;
        await failsAs(remove(ref('db'), { force: false }), 'conflict');
        expect(world.state.containers).toHaveLength(4);
        await remove(ref('db'), { force: true });
        await failsAs(world.ports.containers.inspect(ref('db')), 'not-found');
      });

      it('leaves a container alone whose image has not changed', async () => {
        const { startUpdate, updateProgress } = world.ports.containers;
        const { id } = await startUpdate(ref('db'));
        let update = await updateProgress(ref(id));
        while (update.phase !== 'unchanged' && update.phase !== 'failed') {
          await delay(5);
          update = await updateProgress(ref(id));
        }
        expect(update).toEqual({
          id,
          containerId: fakeId('db'),
          name: 'db',
          image: 'postgres:17',
          phase: 'unchanged',
          message: null,
        });
        expect(world.state.container('db').State.Running).toBe(true);
      });

      const finished = async (id: string) => {
        const { updateProgress } = world.ports.containers;
        let progress = await updateProgress(ref(id));
        while (['queued', 'replacing', 'checking'].includes(progress.phase)) {
          await delay(5);
          progress = await updateProgress(ref(id));
        }
        return progress;
      };

      it('says what an edit starts from', async () => {
        const settings = await world.ports.containers.settings(ref('db'));
        expect(settings).toEqual({
          editRefusal: null,
          copyRefusal: null,
          values: {
            name: 'db',
            running: true,
            composeProject: null,
            image: {
              reference: 'postgres:17',
              hasMoved: false,
              ports: [],
              labels: [],
              volumes: [],
            },
            env: [],
            ports: [
              {
                containerPort: 5432,
                protocol: 'tcp',
                hostIp: '127.0.0.1',
                hostPort: 15432,
              },
            ],
            keptPorts: [],
            publishesAllPorts: false,
            portsRefusal: null,
            mounts: [
              {
                type: 'volume',
                source: 'data',
                target: '/data',
                readOnly: false,
              },
            ],
            keptMounts: [],
            mountsRefusal: null,
            limits: { memoryBytes: null, nanoCpus: null },
            restartPolicy: { name: 'no', maximumRetries: 0 },
            host: { cpus: 8, memoryBytes: 16_000_000_000 },
          },
        });
      });

      it('gives no values of a container that the guard keeps', async () => {
        await expect(
          world.ports.containers.settings(ref('guarded')),
        ).resolves.toEqual({
          editRefusal: guardedRefusal,
          copyRefusal: guardedRefusal,
          values: null,
        });
      });

      it('edits a container that is off, and changes nothing else about it', async () => {
        await world.ports.containers.stop(ref('db'));
        const { id } = await world.ports.containers.startEdit(ref('db'), {
          changes: { env: { set: { TZ: 'UTC' }, remove: [] } },
          acceptNewImage: false,
        });
        const { phase, containerId } = await finished(id);
        expect(phase).toBe('updated');
        const now = world.state.container('db');
        expect(now.Id).toBe(containerId);
        expect(containerId).not.toBe(fakeId('db'));
        expect(now.Config.Env).toEqual(['TZ=UTC']);
        expect(now.State.Running).toBe(false);
        expect(now.Mounts).toEqual([
          expect.objectContaining({ Name: 'data', Destination: '/data' }),
        ]);
        expect(world.state.containers).toHaveLength(4);
      });

      it('copies a container and leaves the original alone', async () => {
        const before = structuredClone(world.state.container('db'));
        const { id, leftOut } = await world.ports.containers.copy(ref('db'), {
          name: 'db-2',
          start: false,
          changes: {},
          acceptNewImage: false,
        });
        expect(leftOut).toEqual([]);
        expect(world.state.container('db-2')).toMatchObject({
          Id: id,
          State: { Running: false },
        });
        expect(world.state.container('db')).toEqual(before);
      });

      it('refuses an edit and a copy that cannot work', async () => {
        const { startEdit, copy } = world.ports.containers;
        const request = { start: false, changes: {}, acceptNewImage: false };
        await failsAs(copy(ref('db'), { ...request, name: 'web' }), 'conflict');
        // Its image is not on the host.
        await failsAs(
          copy(ref('web'), { ...request, name: 'web-2' }),
          'conflict',
        );
        await failsAs(
          startEdit(ref('db'), {
            changes: { limits: { memoryBytes: null, nanoCpus: 9e9 } },
            acceptNewImage: false,
          }),
          'refused',
        );
        expect(world.state.containers).toHaveLength(4);
      });

      it('changes nothing the guard refuses', async () => {
        const { containers } = world.ports;
        const { start, stop, remove } = containers;
        await refused(start(ref('guarded')));
        await refused(stop(ref('guarded')));
        await refused(containers.restart(ref('guarded')));
        await refused(containers.kill(ref('guarded')));
        await refused(containers.pause(ref('guarded')));
        await refused(containers.unpause(ref('guarded')));
        await refused(containers.rename(ref('guarded'), 'free'));
        await refused(containers.startUpdate(ref('guarded')));
        const edit = {
          changes: { restartPolicy: { name: 'no', maximumRetries: 0 } },
          acceptNewImage: false,
        } as const;
        await refused(containers.startEdit(ref('guarded'), edit));
        await refused(
          containers.copy(ref('guarded'), {
            ...edit,
            name: 'free',
            start: true,
          }),
        );
        expect(world.state.containers).toHaveLength(4);
        await refused(remove(ref('guarded'), { force: true }));
        expect(world.state.container('guarded').State.Running).toBe(true);
      });

      it('does not know a container that is gone', async () => {
        const gone = ref('gone');
        const { containers } = world.ports;
        for (const action of [
          () => containers.inspect(gone),
          () => containers.summary(gone),
          () => containers.changeTarget(gone),
          () => containers.stats(gone),
          () => containers.processes(gone),
          () => containers.openLogs(gone, { tail: 1, sinceSeconds: null }),
          () => containers.start(gone),
          () => containers.stop(gone),
          () => containers.restart(gone),
          () => containers.kill(gone),
          () => containers.pause(gone),
          () => containers.unpause(gone),
          () => containers.rename(gone, 'free'),
          () => containers.remove(gone, { force: true }),
          () => containers.startUpdate(gone),
          () => containers.updateProgress(gone),
          () => containers.settings(gone),
          () =>
            containers.startEdit(gone, { changes: {}, acceptNewImage: false }),
          () =>
            containers.copy(gone, {
              name: 'free',
              start: false,
              changes: {},
              acceptNewImage: false,
            }),
        ])
          await failsAs(action(), 'not-found');
      });
    });

    describe('images', () => {
      it('lists and inspects images', async () => {
        const rows = await world.ports.images.list(world.hostId);
        expect(rows.map(({ repoTags }) => repoTags)).toEqual([
          ['postgres:17'],
          ['nginx:1'],
          ['guarded:1'],
        ]);
        for (const id of [postgres, 'postgres:17']) {
          const { image, inspect } = await world.ports.images.inspect(ref(id));
          expect(image).toMatchObject({ id: postgres, sizeBytes: 1_000 });
          expect(inspect).toMatchObject({ Id: postgres });
        }
        await failsAs(world.ports.images.inspect(ref('gone:1')), 'not-found');
      });

      it('removes an image that nothing uses', async () => {
        const { remove } = world.ports.images;
        await remove(ref(nginx), { force: false });
        expect(world.state.images.map(({ Id }) => Id)).not.toContain(nginx);
        await failsAs(remove(ref(nginx), { force: false }), 'not-found');
        await failsAs(remove(ref(postgres), { force: false }), 'conflict');
        await refused(remove(ref('guarded:1'), { force: true }));
      });

      it('asks the registry for a digest and pulls nothing', async () => {
        const images = world.state.images.length;
        await expect(
          world.ports.images.registryDigest(world.hostId, 'postgres:17'),
        ).resolves.toBe(`sha256:${fakeId('digest of postgres:17')}`);
        expect(world.state.images).toHaveLength(images);
      });

      it('pulls an image and says how far it is', async () => {
        const { startPull, pullProgress } = world.ports.images;
        const { id } = await startPull(world.hostId, 'redis:8');
        let progress = await pullProgress(ref(id));
        while (progress.phase !== 'pulled' && progress.phase !== 'failed') {
          await delay(5);
          progress = await pullProgress(ref(id));
        }
        expect(progress).toEqual({
          id,
          image: 'redis:8',
          phase: 'pulled',
          message: null,
        });
        expect(world.state.image('redis:8')).toBeDefined();
        await failsAs(pullProgress(ref('no-such-pull')), 'not-found');
      });
    });

    describe('networks', () => {
      it('lists and inspects networks', async () => {
        const rows = await world.ports.networks.list(world.hostId);
        expect(rows.map(({ name: network }) => network)).toEqual([
          'lab',
          'empty',
          'guarded',
        ]);
        const { network, inspect } = await world.ports.networks.inspect(
          ref('lab'),
        );
        expect(network).toMatchObject({
          id: lab,
          subnets: ['172.20.0.0/16'],
          gateways: ['172.20.0.1'],
          containers: [fakeId('db'), fakeId('guarded')],
        });
        expect(inspect).toMatchObject({ Id: lab, Name: 'lab' });
        await failsAs(world.ports.networks.inspect(ref('gone')), 'not-found');
      });

      it('removes a network that nothing uses', async () => {
        const { remove } = world.ports.networks;
        await remove(ref('empty'));
        expect(world.state.networks.map(({ Name }) => Name)).toEqual([
          'lab',
          'guarded',
        ]);
        await failsAs(remove(ref('empty')), 'not-found');
        await failsAs(remove(ref('lab')), 'conflict');
        await refused(remove(ref('guarded')));
      });

      it('detaches a container and answers with the full ids', async () => {
        const { detach } = world.ports.networks;
        await expect(detach(ref('lab'), 'db')).resolves.toEqual({
          networkId: lab,
          containerId: fakeId('db'),
        });
        await failsAs(detach(ref('lab'), 'db'), 'conflict');
        await failsAs(detach(ref('lab'), 'gone'), 'not-found');
        await failsAs(detach(ref('gone'), 'db'), 'not-found');
        await refused(detach(ref('lab'), 'guarded'));
      });

      it('attaches a container with the address and names it was given', async () => {
        const { connect } = world.ports.networks;
        await expect(
          connect(ref('empty'), 'db', {
            ipv4Address: '172.20.0.9',
            ipv6Address: null,
            aliases: ['store'],
          }),
        ).resolves.toEqual({
          networkId: fakeId('network empty'),
          containerId: fakeId('db'),
        });
        const { Networks } = world.state.container('db').NetworkSettings;
        expect(Object.keys(Networks)).toEqual(['lab', 'empty']);
        expect(Networks.empty).toMatchObject({
          IPAMConfig: { IPv4Address: '172.20.0.9' },
          Aliases: ['store'],
        });
      });

      it('attaches nothing twice, to nothing that is gone, and no address of another subnet', async () => {
        const { connect } = world.ports.networks;
        const anywhere = { ipv4Address: null, ipv6Address: null, aliases: [] };
        await connect(ref('lab'), 'web', anywhere);
        await failsAs(connect(ref('lab'), 'web', anywhere), 'conflict');
        await failsAs(connect(ref('lab'), 'gone', anywhere), 'not-found');
        await failsAs(connect(ref('gone'), 'web', anywhere), 'not-found');
        await refused(connect(ref('empty'), 'guarded', anywhere));
        await refused(connect(ref('guarded'), 'web', anywhere));
        await failsAs(
          connect(ref('empty'), 'web', {
            ...anywhere,
            ipv4Address: '10.0.0.9',
          }),
          'refused',
        );
        expect(world.state.network('empty').Containers).toEqual({});
      });
    });

    describe('volumes', () => {
      it('lists and inspects volumes with what mounts them', async () => {
        const rows = await world.ports.volumes.list(world.hostId);
        expect(
          rows.map(({ name: volume, containers }) => [
            volume,
            containers.map((container) => container.name),
          ]),
        ).toEqual([
          ['data', ['db']],
          ['old', []],
          ['guarded', []],
        ]);
        const { volume, inspect } = await world.ports.volumes.inspect(
          ref('data'),
        );
        expect(volume.containers).toEqual([{ id: fakeId('db'), name: 'db' }]);
        expect(inspect).toMatchObject({ Name: 'data', Driver: 'local' });
        await failsAs(world.ports.volumes.inspect(ref('gone')), 'not-found');
      });

      it('removes a volume that nothing uses', async () => {
        const { remove } = world.ports.volumes;
        await remove(ref('old'));
        expect(world.state.volumes.map(({ Name }) => Name)).toEqual([
          'data',
          'guarded',
        ]);
        await failsAs(remove(ref('old')), 'not-found');
        await failsAs(remove(ref('data')), 'conflict');
        await refused(remove(ref('guarded')));
      });
    });

    it('describes the engine', async () => {
      await expect(world.ports.system.info(world.hostId)).resolves.toEqual({
        name: 'engine-host',
        serverVersion: '29.1.0',
        operatingSystem: 'Ubuntu 26.04 LTS',
        architecture: 'x86_64',
        kernelVersion: '7.0.0',
        cpus: 8,
        memoryBytes: 16_000_000_000,
        dataRoot: '/var/lib/docker',
        storageDriver: 'overlayfs',
        details: expect.objectContaining({
          containers: { total: 3, running: 2, paused: 0, stopped: 1 },
          loggingDriver: 'json-file',
          securityOptions: ['seccomp'],
        }),
      });
    });
  });
};
