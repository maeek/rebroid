import { ConfigService } from '@nestjs/config';
import type Dockerode from 'dockerode';
import { Duplex, Readable } from 'node:stream';
import { text } from 'node:stream/consumers';
import { DockerContainerLifecycleService } from '../../containers/services/docker-container-lifecycle.service';
import { DockerRebroidIdentityService } from '../../containers/services/docker-rebroid-identity.service';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { dockerResource } from '../../engine/utils/docker-mutation-queue';
import type { DockerResourceRuntimePort } from '../../contracts/docker-resource-runtime.port';
import { VolumeArchiveHelperUnavailableError } from '../../contracts/docker-volume-archive.port';
import { DockerHelperImageService } from './docker-helper-image.service';
import { DockerVolumeArchiveService } from './docker-volume-archive.service';

const notFound = Object.assign(new Error('no such object'), {
  statusCode: 404,
});

const deferred = <T = void>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
};

/** Docker's multiplexed attach framing: stream type, three zero bytes, big-endian length. */
const frame = (stream: 1 | 2, payload: string | Buffer) => {
  const body = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  const header = Buffer.alloc(8);
  header.writeUInt8(stream, 0);
  header.writeUInt32BE(body.length, 4);
  return Buffer.concat([header, body]);
};

/** A helper container whose attach stream, stdin and exit the test drives. */
function fakeHelper() {
  const stdin: Buffer[] = [];
  const stdinEnded = deferred();
  const attach = new Duplex({
    read() {},
    write(chunk: Buffer, _encoding, callback) {
      stdin.push(chunk);
      callback();
    },
    final(callback) {
      stdinEnded.resolve();
      callback();
    },
  });
  const exit = deferred<{ StatusCode: number }>();
  const started = deferred();
  const container = {
    id: 'helper-id',
    start: jest.fn(() => {
      started.resolve();
      return Promise.resolve();
    }),
    wait: jest.fn(() => exit.promise),
    kill: jest.fn(() => {
      exit.resolve({ StatusCode: 137 });
      attach.push(null);
      return Promise.resolve();
    }),
    remove: jest.fn(() => Promise.resolve()),
  };
  return {
    container,
    attach,
    stdin,
    stdinEnded: stdinEnded.promise,
    started: started.promise,
    stdout: (payload: string | Buffer) => attach.push(frame(1, payload)),
    stderr: (payload: string) => attach.push(frame(2, payload)),
    exit: (StatusCode: number) => {
      attach.push(null);
      exit.resolve({ StatusCode });
    },
  };
}

function fixture({
  helperImage = 'sha256:app',
  existingVolumes = ['data'],
  maxConcurrentLongOperations = 4,
}: {
  helperImage?: string | null;
  existingVolumes?: string[];
  maxConcurrentLongOperations?: number;
} = {}) {
  const config = new ConfigService({
    app: {
      docker: {
        socketPath: '/var/run/docker.sock',
        requestTimeoutMs: 15_000,
        slowRequestWarningMs: 5_000,
        maxConcurrentReads: 4,
        longOperationTimeoutMs: 30_000,
        maxConcurrentLongOperations,
        resourcePrefix: 'rebroid',
      },
      backups: { helperImage: '' },
    },
  });
  const engine = new DockerEngineService(config);
  const images = new DockerHelperImageService(engine, config);
  jest.spyOn(images, 'resolve').mockResolvedValue(helperImage);
  const volumes = new Set(existingVolumes);
  const volumeRemove = jest.fn(() => Promise.resolve());
  jest.spyOn(engine.docker, 'getVolume').mockImplementation(
    (name: string) =>
      ({
        inspect: jest.fn(() =>
          volumes.has(name)
            ? Promise.resolve({ Name: name })
            : Promise.reject(notFound),
        ),
        remove: volumeRemove,
      }) as never,
  );
  const listContainers = jest
    .spyOn(engine.docker, 'listContainers')
    .mockResolvedValue([]);
  const leftover = { remove: jest.fn(() => Promise.resolve()) };
  jest.spyOn(engine.docker, 'getContainer').mockReturnValue(leftover as never);
  const helpers: ReturnType<typeof fakeHelper>[] = [];
  let script: (helper: ReturnType<typeof fakeHelper>) => void = (helper) => {
    void helper.started.then(() => helper.exit(0));
  };
  const createContainer = jest
    .spyOn(engine.streamDocker, 'createContainer')
    .mockImplementation(() => {
      const helper = fakeHelper();
      helpers.push(helper);
      script(helper);
      return Promise.resolve(helper.container as never);
    });
  // The service attaches through the modem so no request body reaches stdin.
  const dial = jest
    .spyOn(engine.streamDocker.modem, 'dial')
    .mockImplementation(((
      options: { path: string },
      callback: (error: unknown, stream: unknown) => void,
    ) => {
      const helper = helpers.find(({ container }) =>
        options.path.startsWith(`/containers/${container.id}/attach?`),
      );
      callback(
        helper ? null : new Error(`unexpected request ${options.path}`),
        helper?.attach,
      );
    }) as never);
  const resources = {
    createVolume: jest.fn(() => Promise.resolve({})),
  };
  const service = new DockerVolumeArchiveService(
    engine,
    images,
    resources as unknown as DockerResourceRuntimePort,
    new DockerRebroidIdentityService(
      engine,
      new DockerContainerLifecycleService(engine),
      config,
    ),
  );
  return {
    service,
    engine,
    images,
    helpers,
    createContainer,
    listContainers,
    leftover,
    volumes,
    volumeRemove,
    resources,
    dial,
    onHelper: (next: typeof script) => {
      script = next;
    },
    lastOptions: () =>
      createContainer.mock.calls.at(
        -1,
      )?.[0] as Dockerode.ContainerCreateOptions,
  };
}

describe('DockerVolumeArchiveService', () => {
  afterEach(() => jest.restoreAllMocks());

  describe('exportVolume', () => {
    it('streams tar | zstd from a read-only helper that can only read files', async () => {
      const { service, onHelper, lastOptions, helpers } = fixture();
      onHelper((helper) => {
        void helper.started.then(() => {
          helper.stderr('tar: socket ignored\n');
          helper.stdout('zstd-');
          helper.stdout('archive');
          helper.exit(0);
        });
      });
      let received = '';

      await service.exportVolume({
        volumeName: 'data',
        excludes: ['./data/*/cache', "./media/0/it's $(rm -rf)"],
        signal: new AbortController().signal,
        consume: async (archive) => {
          received = await text(archive);
        },
      });

      expect(received).toBe('zstd-archive');
      const options = lastOptions();
      expect(options).toMatchObject({
        Image: 'sha256:app',
        User: '0:0',
        Env: [],
        Tty: false,
        OpenStdin: false,
        NetworkDisabled: true,
        HostConfig: {
          NetworkMode: 'none',
          ReadonlyRootfs: true,
          CapDrop: ['ALL'],
          CapAdd: ['DAC_READ_SEARCH'],
          SecurityOpt: ['no-new-privileges:true'],
          Mounts: [
            {
              Type: 'volume',
              Source: 'data',
              Target: '/v',
              ReadOnly: true,
              VolumeOptions: { NoCopy: true },
            },
          ],
        },
        Labels: {
          'com.rebroid.managed': 'true',
          'com.rebroid.component': 'volume-archive-helper',
          'com.rebroid.resource-prefix': 'rebroid',
        },
      });
      expect(options.HostConfig?.Binds ?? []).toEqual([]);
      expect(options.HostConfig?.Privileged).toBeFalsy();
      // Untrusted patterns are arguments to a fixed script, never part of it.
      const [, script, , ...args] = options.Cmd ?? [];
      expect(options.Entrypoint).toEqual(['/bin/sh']);
      expect(script).toContain(
        "tar --create --file=- --numeric-owner --xattrs --xattrs-include='*' --acls --sparse --anchored --no-wildcards-match-slash --wildcards",
      );
      expect(script).toContain('zstd');
      expect(script).not.toContain('cache');
      expect(args).toEqual([
        '--exclude=./data/*/cache',
        "--exclude=./media/0/it's $(rm -rf)",
      ]);
      expect(helpers[0].container.remove).toHaveBeenCalledWith(
        expect.objectContaining({ force: true }),
      );
    });

    it('rejects exclude patterns outside the volume root before starting a helper', async () => {
      const { service, createContainer } = fixture();

      for (const pattern of ['/etc', 'cache', './a\nb', '--files-from=x']) {
        await expect(
          service.exportVolume({
            volumeName: 'data',
            excludes: [pattern],
            signal: new AbortController().signal,
            consume: () => Promise.resolve(),
          }),
        ).rejects.toThrow('exclude pattern');
      }
      expect(createContainer).not.toHaveBeenCalled();
    });

    it('fails with the helper error output and removes it when tar fails', async () => {
      const { service, onHelper, helpers } = fixture();
      onHelper((helper) => {
        void helper.started.then(() => {
          helper.stdout('partial');
          helper.stderr('tar: ./x: Cannot open: Permission denied\n');
          helper.exit(2);
        });
      });

      await expect(
        service.exportVolume({
          volumeName: 'data',
          excludes: [],
          signal: new AbortController().signal,
          consume: (archive) => text(archive).then(() => undefined),
        }),
      ).rejects.toThrow(/exited with status 2.*Permission denied/s);
      expect(helpers[0].container.remove).toHaveBeenCalled();
    });

    it('kills and removes the helper when the consumer fails', async () => {
      const { service, onHelper, helpers } = fixture();
      onHelper((helper) => {
        void helper.started.then(() => helper.stdout('chunk'));
      });

      await expect(
        service.exportVolume({
          volumeName: 'data',
          excludes: [],
          signal: new AbortController().signal,
          consume: () => Promise.reject(new Error('disk full')),
        }),
      ).rejects.toThrow('disk full');
      expect(helpers[0].container.kill).toHaveBeenCalled();
      expect(helpers[0].container.remove).toHaveBeenCalledWith(
        expect.objectContaining({ force: true }),
      );
    });

    it('holds its operation slot until the helper is removed after cancellation', async () => {
      const { service, engine, onHelper, helpers } = fixture({
        maxConcurrentLongOperations: 1,
      });
      const removal = deferred();
      onHelper((helper) => {
        helper.container.remove.mockImplementation(() => removal.promise);
        void helper.started.then(() => helper.stdout('chunk'));
      });
      const cancellation = new AbortController();
      const consuming = deferred();
      const exported = service.exportVolume({
        volumeName: 'data',
        excludes: [],
        signal: cancellation.signal,
        consume: (archive, signal) =>
          new Promise((_resolve, reject) => {
            archive.resume();
            signal.addEventListener('abort', () => reject(signal.reason), {
              once: true,
            });
            consuming.resolve();
          }),
      });
      const rejected = expect(exported).rejects.toThrow('backup cancelled');
      await consuming.promise;

      cancellation.abort(new Error('backup cancelled'));
      const next = jest.fn(() => Promise.resolve());
      const queued = engine.longOperation('next', 'Next operation', next);
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(helpers[0].container.kill).toHaveBeenCalled();
      expect(next).not.toHaveBeenCalled();
      removal.resolve();
      await rejected;
      await queued;
      expect(next).toHaveBeenCalled();
    });

    it('holds the volume lock so a removal waits for the helper', async () => {
      const { service, onHelper, volumeRemove } = fixture();
      const exit = deferred();
      onHelper((helper) => {
        void exit.promise.then(() => helper.exit(0));
      });
      const exported = service.exportVolume({
        volumeName: 'data',
        excludes: [],
        signal: new AbortController().signal,
        consume: (archive) => text(archive).then(() => undefined),
      });
      await new Promise((resolve) => setTimeout(resolve, 10));

      const removed = service.removeVolume('data');
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(volumeRemove).not.toHaveBeenCalled();
      exit.resolve();
      await exported;
      await removed;
      expect(volumeRemove).toHaveBeenCalled();
    });

    it('releases the Docker queue while the helper streams, so prunes and device starts still run', async () => {
      const { service, engine, onHelper, helpers } = fixture();
      const exit = deferred();
      onHelper((helper) => {
        void exit.promise.then(() => helper.exit(0));
      });
      const exported = service.exportVolume({
        volumeName: 'data',
        excludes: [],
        signal: new AbortController().signal,
        consume: (archive) => text(archive).then(() => undefined),
      });
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(helpers[0].container.start).toHaveBeenCalled();

      await expect(
        engine.mutate(() => Promise.resolve('pruned'), 'Prune volumes'),
      ).resolves.toBe('pruned');
      await expect(
        engine.mutate(() => Promise.resolve('started'), 'Start device', {
          resources: [dockerResource.volume('data')],
        }),
      ).resolves.toBe('started');

      exit.resolve();
      await exported;
    });

    it('creates and starts the helper only between other Docker changes', async () => {
      const { service, engine, createContainer } = fixture();
      const prune = deferred();
      const pruning = engine.mutate(() => prune.promise, 'Prune containers');
      const exported = service.exportVolume({
        volumeName: 'data',
        excludes: [],
        signal: new AbortController().signal,
        consume: (archive) => text(archive).then(() => undefined),
      });
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(createContainer).not.toHaveBeenCalled();
      prune.resolve();
      await pruning;
      await exported;
      expect(createContainer).toHaveBeenCalledTimes(1);
    });

    it('removes a helper Docker created when the create response is lost', async () => {
      const { service, engine, createContainer } = fixture();
      createContainer.mockRejectedValueOnce(new Error('connection reset'));
      const orphan = { remove: jest.fn(() => Promise.resolve()) };
      const getContainer = jest
        .spyOn(engine.streamDocker, 'getContainer')
        .mockReturnValue(orphan as never);

      await expect(
        service.exportVolume({
          volumeName: 'data',
          excludes: [],
          signal: new AbortController().signal,
          consume: () => Promise.resolve(),
        }),
      ).rejects.toThrow('connection reset');
      const { name } = createContainer.mock
        .calls[0][0] as Dockerode.ContainerCreateOptions;
      expect(name).toMatch(/^rebroid-volume-archive-helper-/);
      expect(getContainer).toHaveBeenCalledWith(name);
      expect(orphan.remove).toHaveBeenCalledWith(
        expect.objectContaining({ force: true }),
      );
    });

    it('refuses a missing volume instead of letting Docker create it', async () => {
      const { service, createContainer } = fixture({ existingVolumes: [] });

      await expect(
        service.exportVolume({
          volumeName: 'data',
          excludes: [],
          signal: new AbortController().signal,
          consume: () => Promise.resolve(),
        }),
      ).rejects.toThrow('Docker volume data does not exist');
      expect(createContainer).not.toHaveBeenCalled();
    });

    it('refuses to run without a helper image', async () => {
      const { service, createContainer } = fixture({ helperImage: null });

      await expect(service.helperAvailable()).resolves.toBe(false);
      await expect(
        service.exportVolume({
          volumeName: 'data',
          excludes: [],
          signal: new AbortController().signal,
          consume: () => Promise.resolve(),
        }),
      ).rejects.toBeInstanceOf(VolumeArchiveHelperUnavailableError);
      expect(createContainer).not.toHaveBeenCalled();
    });

    it('removes helpers an interrupted run left behind before mounting volumes', async () => {
      const { service, listContainers, leftover, createContainer } = fixture();
      listContainers.mockResolvedValue([{ Id: 'old-helper' }] as never);

      await service.exportVolume({
        volumeName: 'data',
        excludes: [],
        signal: new AbortController().signal,
        consume: (archive) => text(archive).then(() => undefined),
      });

      expect(listContainers).toHaveBeenCalledWith(
        expect.objectContaining({
          all: true,
          filters: {
            label: [
              'com.rebroid.managed=true',
              'com.rebroid.component=volume-archive-helper',
              'com.rebroid.resource-prefix=rebroid',
            ],
          },
        }),
      );
      expect(leftover.remove).toHaveBeenCalledWith(
        expect.objectContaining({ force: true, v: true }),
      );
      expect(leftover.remove.mock.invocationCallOrder[0]).toBeLessThan(
        createContainer.mock.invocationCallOrder[0],
      );
    });
  });

  describe('importVolume', () => {
    it('feeds the archive to a read-write helper with only extraction capabilities', async () => {
      const { service, onHelper, lastOptions, helpers, dial } = fixture();
      onHelper((helper) => {
        void helper.stdinEnded.then(() => helper.exit(0));
      });

      await service.importVolume({
        volumeName: 'data',
        source: Readable.from([Buffer.from('tar.'), Buffer.from('zst')]),
        signal: new AbortController().signal,
      });

      expect(Buffer.concat(helpers[0].stdin).toString()).toBe('tar.zst');
      const options = lastOptions();
      expect(options).toMatchObject({
        OpenStdin: true,
        StdinOnce: true,
        AttachStdin: true,
        HostConfig: {
          NetworkMode: 'none',
          CapDrop: ['ALL'],
          CapAdd: ['CHOWN', 'FOWNER', 'DAC_OVERRIDE', 'MKNOD', 'SETFCAP'],
          Mounts: [
            expect.objectContaining({
              Source: 'data',
              Target: '/v',
              ReadOnly: false,
            }),
          ],
        },
      });
      const script = options.Cmd?.[1] ?? '';
      expect(script).toContain('zstd');
      expect(script).toContain(
        "tar --extract --file=- --numeric-owner --same-owner --preserve-permissions --xattrs --xattrs-include='*' --acls",
      );
      expect(dial).toHaveBeenCalledWith(
        expect.objectContaining({
          path: '/containers/helper-id/attach?',
          method: 'POST',
          options: { stream: true, stdout: true, stderr: true, stdin: true },
          file: Buffer.alloc(0),
          hijack: true,
          openStdin: true,
        }),
        expect.any(Function),
      );
      expect(helpers[0].container.remove).toHaveBeenCalled();
    });

    it('kills the helper when the source fails', async () => {
      const { service, onHelper, helpers } = fixture();
      onHelper(() => undefined);
      const source = new Readable({ read() {} });
      setTimeout(() => source.destroy(new Error('corrupt entry')), 5);

      await expect(
        service.importVolume({
          volumeName: 'data',
          source,
          signal: new AbortController().signal,
        }),
      ).rejects.toThrow('corrupt entry');
      expect(helpers[0].container.kill).toHaveBeenCalled();
      expect(helpers[0].container.remove).toHaveBeenCalled();
    });
  });

  describe('copyVolume and emptyVolume', () => {
    it('copies through tar with the source read-only and the target writable', async () => {
      const { service, lastOptions } = fixture({
        existingVolumes: ['data', 'pre-restore'],
      });

      await service.copyVolume({
        sourceVolume: 'data',
        targetVolume: 'pre-restore',
        signal: new AbortController().signal,
      });

      const options = lastOptions();
      expect(options.HostConfig?.Mounts).toEqual([
        expect.objectContaining({
          Source: 'data',
          Target: '/src',
          ReadOnly: true,
        }),
        expect.objectContaining({
          Source: 'pre-restore',
          Target: '/dst',
          ReadOnly: false,
        }),
      ]);
      expect(options.HostConfig?.CapAdd).toEqual([
        'DAC_READ_SEARCH',
        'CHOWN',
        'FOWNER',
        'DAC_OVERRIDE',
        'MKNOD',
        'SETFCAP',
      ]);
      expect(options.Cmd?.[1]).toContain('--numeric-owner');
    });

    it('refuses to copy a volume onto itself', async () => {
      const { service, createContainer } = fixture();

      await expect(
        service.copyVolume({
          sourceVolume: 'data',
          targetVolume: 'data',
          signal: new AbortController().signal,
        }),
      ).rejects.toThrow('onto itself');
      expect(createContainer).not.toHaveBeenCalled();
    });

    it('empties the volume contents and keeps the volume', async () => {
      const { service, lastOptions, volumeRemove } = fixture();

      await service.emptyVolume({
        volumeName: 'data',
        signal: new AbortController().signal,
      });

      const options = lastOptions();
      expect(options.HostConfig?.Mounts).toEqual([
        expect.objectContaining({ Source: 'data', ReadOnly: false }),
      ]);
      expect(options.HostConfig?.CapAdd).toEqual(['DAC_OVERRIDE', 'FOWNER']);
      expect(options.Cmd?.[1]).toContain('-mindepth 1');
      expect(volumeRemove).not.toHaveBeenCalled();
    });
  });

  describe('volumeFilesystemFreeBytes', () => {
    it('reads free space with df from an anonymous volume it removes', async () => {
      const { service, onHelper, lastOptions, helpers } = fixture();
      onHelper((helper) => {
        void helper.started.then(() => {
          helper.stdout(
            'Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/vda1 1000 400 600 40% /v\n',
          );
          helper.exit(0);
        });
      });

      await expect(service.volumeFilesystemFreeBytes()).resolves.toBe(
        600 * 1024,
      );
      const options = lastOptions();
      expect(options.Entrypoint).toEqual(['df']);
      expect(options.Cmd).toEqual(['-P', '-k', '/v']);
      expect(options.Volumes).toEqual({ '/v': {} });
      expect(options.HostConfig?.CapAdd).toEqual([]);
      expect(helpers[0].container.remove).toHaveBeenCalledWith(
        expect.objectContaining({ force: true, v: true }),
      );
    });

    it('reports null when the helper is unavailable or df fails', async () => {
      const unavailable = fixture({ helperImage: null });
      await expect(
        unavailable.service.volumeFilesystemFreeBytes(),
      ).resolves.toBeNull();

      const failing = fixture();
      failing.onHelper((helper) => {
        void helper.started.then(() => helper.exit(1));
      });
      await expect(
        failing.service.volumeFilesystemFreeBytes(),
      ).resolves.toBeNull();
    });
  });

  describe('volume inventory', () => {
    it('lists volumes with their labels and reports existence', async () => {
      const { service, engine } = fixture({ existingVolumes: ['data'] });
      jest.spyOn(engine.docker, 'listVolumes').mockResolvedValue({
        Volumes: [
          { Name: 'data', Labels: { 'com.rebroid.managed': 'true' } },
          { Name: 'other', Labels: null },
        ],
        Warnings: [],
      } as never);

      await expect(service.listVolumes()).resolves.toEqual([
        { name: 'data', labels: { 'com.rebroid.managed': 'true' } },
        { name: 'other', labels: {} },
      ]);
      await expect(service.volumeExists('data')).resolves.toBe(true);
      await expect(service.volumeExists('missing')).resolves.toBe(false);
    });

    it('names the running device runtimes under this prefix', async () => {
      const { service, listContainers } = fixture();
      listContainers.mockResolvedValue([
        { Id: 'a', Names: ['/rebroid-signal'] },
        { Id: 'b', Names: [] },
      ] as never);

      await expect(service.runningDeviceRuntimes()).resolves.toEqual([
        'rebroid-signal',
        'b',
      ]);
      expect(listContainers).toHaveBeenCalledWith(
        expect.objectContaining({
          filters: {
            label: [
              'com.rebroid.managed=true',
              'com.rebroid.component=runtime',
              'com.rebroid.resource-prefix=rebroid',
            ],
            status: ['running'],
          },
        }),
      );
    });

    it('creates device volumes the way device starts do', async () => {
      const { service, resources } = fixture();

      await service.createDeviceVolume({
        applicationId: 'app-1',
        volumeName: 'rebroid-app-1-data',
        profileName: 'work',
      });

      expect(resources.createVolume).toHaveBeenCalledWith(
        'app-1',
        'rebroid-app-1-data',
        'work',
      );
    });

    it('creates labelled non-device volumes and refuses existing names', async () => {
      const { service, engine } = fixture({ existingVolumes: ['taken'] });
      const createVolume = jest
        .spyOn(engine.docker, 'createVolume')
        .mockResolvedValue({} as never);

      await service.createVolume({
        name: 'rebroid-pre-restore-1',
        component: 'pre-restore-volume',
        labels: {
          'com.rebroid.restore-id': 'r1',
          'com.rebroid.managed': 'false',
        },
      });

      expect(createVolume).toHaveBeenCalledWith(
        expect.objectContaining({
          Name: 'rebroid-pre-restore-1',
          Labels: {
            'com.rebroid.restore-id': 'r1',
            'com.rebroid.managed': 'true',
            'com.rebroid.component': 'pre-restore-volume',
            'com.rebroid.resource-prefix': 'rebroid',
          },
        }),
      );
      await expect(
        service.createVolume({
          name: 'taken',
          component: 'pre-restore-volume',
        }),
      ).rejects.toThrow('already exists');
    });

    it('removes volumes and ignores missing ones', async () => {
      const { service, volumeRemove } = fixture();
      volumeRemove.mockRejectedValueOnce(notFound);

      await expect(service.removeVolume('gone')).resolves.toBeUndefined();
      await service.removeVolume('data');
      expect(volumeRemove).toHaveBeenCalledTimes(2);
    });
  });
});
