import { gappsBuilderFor } from '../gapps/registry';
import {
  diskLowRefusal,
  FakeHostDisk,
} from '../../host-disk/testing/fake-host-disk';
import { InstanceAdmissionService } from '../../instance-admission/instance-admission.service';
import { Readable } from 'node:stream';
import type { DockerImageBuildRequest } from '../../docker/contracts/docker-image-runtime.port';
import { supportedGappsAndroidVersions } from '@rebroid/core/android/redroid-runtime';
import type { ContainerImageBuildJob } from '../entities/container-image-build-job.entity';
import { requiredRuntimeImageLabels } from '../utils/container-image-dockerfile-labels';
import type { ContainerImageBuildJobService } from './container-image-build-job.service';
import { ContainerImageBuildLifecycleService } from './container-image-build-lifecycle.service';
import { ContainerImageGappsBuilderService } from './container-image-gapps-builder.service';
import { jobLogRecorder } from '../../job-log/testing/job-log-recorder';

const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));
const deferred = <T>() => {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((settle, fail) => {
    resolve = settle;
    reject = fail;
  });
  return { promise, resolve, reject };
};

describe('ContainerImageGappsBuilderService', () => {
  it('rechecks the queue when admission completes during an empty lookup', async () => {
    const build = createQueuedBuild('14');
    const lookup = deferred<null>();
    build.jobs.findNextQueuedGappsJob.mockImplementationOnce(
      () => lookup.promise,
    );
    await build.service.onModuleInit();
    await nextTurn();
    try {
      const queued = await build.service.startBuild({
        androidVersion: '14',
        targetImage: 'local/test:14',
      });
      expect(build.jobs.findNextQueuedGappsJob).toHaveBeenCalledTimes(1);
      lookup.resolve(null);
      await nextTurn();
      expect(await build.jobs.getJob(queued.id)).toMatchObject({
        status: 'succeeded',
      });
      expect(build.lifecycle.activeBuildIds()).toEqual([]);
    } finally {
      lookup.resolve(null);
      build.service.onModuleDestroy();
    }
  });

  it('refuses a new GApps build with the restore conflict once admission closes', async () => {
    const build = createQueuedBuild('14');
    await build.admission.close();

    await expect(
      build.service.startBuild({
        androidVersion: '14',
        targetImage: 'local/test:14',
      }),
    ).rejects.toEqual(
      expect.objectContaining({
        response: expect.objectContaining({ code: 'restore_in_progress' }),
      }),
    );
    expect(build.jobs.createQueuedJob).not.toHaveBeenCalled();
  });

  it('refuses a new GApps build on a full disk before queueing it', async () => {
    const build = createQueuedBuild('14');
    build.disk.full = true;

    await expect(
      build.service.startBuild({
        androidVersion: '14',
        targetImage: 'local/test:14',
      }),
    ).rejects.toEqual(diskLowRefusal);
    expect(build.jobs.createQueuedJob).not.toHaveBeenCalled();
  });

  it('holds queued GApps builds while admission is closed and starts them once it reopens', async () => {
    const build = createQueuedBuild('14');
    await build.admission.close();
    await build.service.onModuleInit();
    await nextTurn();
    try {
      expect(await build.jobs.getJob('job-id')).toMatchObject({
        status: 'queued',
      });

      build.admission.reopen();
      await nextTurn();
      await nextTurn();

      expect(await build.jobs.getJob('job-id')).toMatchObject({
        status: 'succeeded',
      });
    } finally {
      build.service.onModuleDestroy();
    }
  });

  it('stops an in-flight queue lookup without inspecting the worker or claiming a job', async () => {
    const build = createQueuedBuild('14');
    const lookup = deferred<ContainerImageBuildJob>();
    build.jobs.findNextQueuedGappsJob.mockImplementationOnce(
      () => lookup.promise,
    );
    await build.service.onModuleInit();
    await nextTurn();
    build.service.onModuleDestroy();
    lookup.resolve(await build.jobs.getJob('job-id'));
    await nextTurn();
    expect(build.workerInventory.hasUnstoppedWorkers).not.toHaveBeenCalled();
    expect(build.jobs.markRunning).not.toHaveBeenCalled();
  });

  it('publishes a newly built package against the checksum recorded before validation', async () => {
    const build = createQueuedBuild('14');
    build.cache.findVerified.mockResolvedValue(null);
    build.packageWorker.buildPackage.mockResolvedValue('/temporary/package');
    build.cache.calculateSha256.mockResolvedValue('recorded-sha256');

    await build.service.onModuleInit();
    await nextTurn();

    expect(build.jobs.updateBuildDetails).toHaveBeenCalledWith('job-id', {
      packageSha256: 'recorded-sha256',
    });
    expect(build.cache.promote).toHaveBeenCalledWith(
      '/temporary/package',
      '14',
      'fixture-revision',
      'recorded-sha256',
      expect.any(AbortSignal),
    );
    expect(build.jobs.markSucceeded).toHaveBeenCalled();
  });

  it.each(['hit', 'miss'])(
    'rejects unpinned Android 16 bytes on a cache %s',
    async (state) => {
      const build = createQueuedBuild('16');
      build.cache.findVerified.mockResolvedValue(
        state === 'hit' ? { sha256: 'other', packagePath: '/cached' } : null,
      );
      build.packageWorker.buildPackage.mockResolvedValue('/temporary');
      build.cache.calculateSha256.mockResolvedValue('other');
      await build.service.onModuleInit();
      await nextTurn();
      expect(build.jobs.markFailed).toHaveBeenCalledWith(
        expect.anything(),
        expect.stringContaining('verified x86-64 recipe'),
      );
      expect(build.cache.promote).not.toHaveBeenCalled();
      if (state === 'miss')
        expect(build.cache.removeTemporary).toHaveBeenCalledWith('/temporary');
      expect(build.images.buildImage).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['13', 'mindthegapps', ''],
    ['14', 'mindthegapps', ''],
    ['15', 'mindthegapps-gsf', '-gsf-compat-v1'],
    ['16', 'android-generic', '-android-generic-v1'],
  ] as const)(
    'executes the advertised Android %s steps and isolates its package cache',
    async (version, recipe, suffix) => {
      const build = createQueuedBuild(version);
      const { preset } = gappsBuilderFor(version);
      build.cache.findVerified.mockResolvedValue(null);
      build.packageWorker.buildPackage.mockResolvedValue('/temporary');
      build.cache.calculateSha256.mockResolvedValue(
        'deed618744e094e6180263f6d33f920fa012750c775d52c272a683c719d3c5b9',
      );
      await build.service.onModuleInit();
      await nextTurn();
      const revision =
        version === '16'
          ? '3cabab37ce0f9d34065e6cf549c72b188a0c3018'
          : 'fixture-revision';
      expect(build.packageWorker.buildPackage).toHaveBeenCalledWith(
        'job-id',
        preset,
        revision,
        expect.any(AbortSignal),
        recipe,
      );
      expect(build.cache.findVerified).toHaveBeenCalledWith(
        version,
        revision + suffix,
        expect.any(AbortSignal),
      );
      expect(build.cache.retainOnly).toHaveBeenCalledWith(
        version,
        revision + suffix,
      );
      const changes = build.jobs.updateBuildDetails.mock.calls.map(
        ([, change]: [string, Partial<ContainerImageBuildJob>]) => change,
      );
      expect(
        changes.filter((change) => change.phase).map((change) => change.phase),
      ).toEqual(preset.workflow.steps.slice(1, -1).map((step) => step.id));
      expect(build.jobs.markSucceeded).toHaveBeenCalled();
    },
  );

  it.each(supportedGappsAndroidVersions)(
    'keeps ReDroid init and its boot arguments for Android %s',
    async (androidVersion) => {
      const build = await runQueuedBuild(androidVersion);

      expect(build.archive.createDirectoryTar).toHaveBeenCalledWith(
        expect.stringContaining(
          'ENTRYPOINT ["/init","qemu=1","androidboot.hardware=redroid","ro.setupwizard.mode=DISABLED"]',
        ),
        '/tmp/work',
      );
      const [dockerfile] = build.archive.createDirectoryTar.mock.calls[0]!;
      expect(dockerfile).toContain(`FROM ${build.baseDigest}\n`);
      expect(dockerfile).toContain('USER 0:0\nCOPY system/ /system/\n');
      expect(dockerfile).toContain('CMD ["androidboot.use_memfd=true"]\n');
      expect(dockerfile).not.toContain('COPY --chmod');
      expect(build.images.buildImage).toHaveBeenCalledWith(
        expect.objectContaining({
          context: build.context,
          targetImage: `local/redroid-gapps:${androidVersion}`,
          operationName: 'container_image_gapps_patch',
          timeoutMs: 60 * 60 * 1000,
          signal: expect.any(AbortSignal),
        }),
      );
      expect(build.jobs.recordProgress).toHaveBeenCalledWith(
        'job-id',
        'Installing payload',
      );
      expect(build.jobs.markSucceeded).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'job-id' }),
        'built-image-id',
      );
    },
  );

  it('fails the build if the output image uses the old shell launcher', async () => {
    const build = await runQueuedBuild('15', [
      '/usr/local/bin/rebroid-gapps-entrypoint',
    ]);

    expect(build.jobs.markFailed).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'job-id' }),
      'Built image local/redroid-gapps:15 has an unexpected startup command.',
    );
    expect(build.metadata.upsert).not.toHaveBeenCalled();
    expect(build.jobs.markSucceeded).not.toHaveBeenCalled();
  });

  it('returns the cancelled row while cleanup keeps the build active and the next job queued', async () => {
    const build = createQueuedBuild('15');
    const nextJob = build.addJob('next-job');
    const buildStarted = deferred<AbortSignal>();
    const saveCancellation = deferred<void>();
    const cleanupStarted = deferred<void>();
    const finishCleanup = deferred<void>();
    const markCancelled = build.jobs.markCancelled.getMockImplementation()!;
    build.jobs.markCancelled.mockImplementationOnce(async (job) => {
      await saveCancellation.promise;
      return markCancelled(job);
    });
    build.images.buildImage.mockImplementationOnce(({ signal }) => {
      if (!signal) throw new Error('Missing cancellation signal');
      return new Promise<void>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), {
          once: true,
        });
        buildStarted.resolve(signal);
      });
    });
    build.packages.cleanup.mockImplementationOnce(() => {
      cleanupStarted.resolve();
      return finishCleanup.promise;
    });

    try {
      await build.service.onModuleInit();
      const signal = await buildStarted.promise;
      const cancelled = build.lifecycle.cancelBuild('job-id');
      await nextTurn();
      expect(signal.aborted).toBe(false);
      saveCancellation.resolve();
      await expect(cancelled).resolves.toMatchObject({ status: 'cancelled' });
      await cleanupStarted.promise;
      await expect(
        build.lifecycle.cancelBuild('job-id'),
      ).resolves.toMatchObject({ status: 'cancelled' });
      expect(build.lifecycle.activeBuildIds()).toEqual(['job-id']);
      expect(nextJob.status).toBe('queued');
      expect(build.images.buildImage).toHaveBeenCalledTimes(1);
      expect(build.jobs.markCancelled).toHaveBeenCalledTimes(1);

      finishCleanup.resolve();
      await nextTurn();
      expect(nextJob.status).toBe('succeeded');
      expect(build.lifecycle.activeBuildIds()).toEqual([]);
    } finally {
      saveCancellation.resolve();
      finishCleanup.resolve();
      build.service.onModuleDestroy();
    }
  });

  it('skips build work when a selected job is cancelled before its claim', async () => {
    const build = createQueuedBuild('15');
    const claimStarted = deferred<void>();
    const claimAllowed = deferred<void>();
    const markRunning = build.jobs.markRunning.getMockImplementation()!;
    build.jobs.markRunning.mockImplementationOnce(async (job) => {
      claimStarted.resolve();
      await claimAllowed.promise;
      return markRunning(job);
    });

    try {
      await build.service.onModuleInit();
      await claimStarted.promise;
      await expect(
        build.lifecycle.cancelBuild('job-id'),
      ).resolves.toMatchObject({ status: 'cancelled' });
      claimAllowed.resolve();
      await nextTurn();
      expect(build.images.pullImage).not.toHaveBeenCalled();
      expect(build.images.buildImage).not.toHaveBeenCalled();
      expect(build.lifecycle.activeBuildIds()).toEqual([]);
    } finally {
      claimAllowed.resolve();
      build.service.onModuleDestroy();
    }
  });

  it('waits for an admitted cache clear before using that Android version', async () => {
    const build = createQueuedBuild('15');
    const finishClear = deferred<void>();
    build.cache.clear.mockReturnValueOnce(finishClear.promise);
    const clear = build.service.clearCache('15');
    try {
      await build.service.onModuleInit();
      await nextTurn();
      expect(build.cache.findVerified).not.toHaveBeenCalled();
      await expect(build.service.clearCache('15')).rejects.toThrow(
        'active build',
      );
      await build.service.clearCache('14');
      finishClear.resolve();
      await clear;
      await nextTurn();
      expect(build.jobs.markSucceeded).toHaveBeenCalledTimes(1);
    } finally {
      finishClear.resolve();
      build.service.onModuleDestroy();
    }
  });

  it('returns success when completion wins the cancellation race', async () => {
    const build = createQueuedBuild('15');
    const buildStarted = deferred<AbortSignal>();
    const finishBuild = deferred<void>();
    const saveCancellation = deferred<void>();
    const markCancelled = build.jobs.markCancelled.getMockImplementation()!;
    build.jobs.markCancelled.mockImplementationOnce(async (job) => {
      await saveCancellation.promise;
      return markCancelled(job);
    });
    build.images.buildImage.mockImplementationOnce(({ signal }) => {
      if (!signal) throw new Error('Missing cancellation signal');
      buildStarted.resolve(signal);
      return finishBuild.promise;
    });

    try {
      await build.service.onModuleInit();
      const signal = await buildStarted.promise;
      const cancelled = build.lifecycle.cancelBuild('job-id');
      await nextTurn();
      finishBuild.resolve();
      await nextTurn();
      saveCancellation.resolve();
      await expect(cancelled).resolves.toMatchObject({ status: 'succeeded' });
      expect(signal.aborted).toBe(false);
    } finally {
      finishBuild.resolve();
      saveCancellation.resolve();
      build.service.onModuleDestroy();
    }
  });

  it('holds the next GApps job until Docker confirms an interrupted worker has stopped', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'setImmediate'] });
    const build = createQueuedBuild('15');
    const nextJob = build.addJob('next-job');
    const workerStarted = deferred<AbortSignal>();
    const finishWorker = deferred<string>();
    build.cache.findVerified.mockResolvedValueOnce(null);
    build.packageWorker.buildPackage.mockImplementationOnce(
      (
        _id: string,
        _preset: unknown,
        _revision: string,
        signal: AbortSignal,
      ) => {
        workerStarted.resolve(signal);
        return finishWorker.promise;
      },
    );

    try {
      await build.service.onModuleInit();
      const signal = await workerStarted.promise;
      await expect(
        build.lifecycle.cancelBuild('job-id'),
      ).resolves.toMatchObject({ status: 'cancelled' });
      expect(signal.aborted).toBe(true);
      expect(nextJob.status).toBe('queued');

      build.workerInventory.hasUnstoppedWorkers.mockResolvedValue(true);
      finishWorker.reject(new Error('Could not confirm worker shutdown'));
      await nextTurn();
      expect(build.lifecycle.activeBuildIds()).toEqual(['job-id']);
      expect(nextJob.status).toBe('queued');
      expect(build.jobs.markRunning).toHaveBeenCalledTimes(1);

      build.workerInventory.hasUnstoppedWorkers.mockRejectedValueOnce(
        new Error('Docker unavailable'),
      );
      await jest.advanceTimersByTimeAsync(5_000);
      expect(nextJob.status).toBe('queued');
      expect(build.jobs.markRunning).toHaveBeenCalledTimes(1);

      build.workerInventory.hasUnstoppedWorkers.mockResolvedValue(false);
      await jest.advanceTimersByTimeAsync(5_000);
      await nextTurn();
      expect(nextJob.status).toBe('succeeded');
      expect(build.lifecycle.activeBuildIds()).toEqual([]);
    } finally {
      build.service.onModuleDestroy();
      jest.useRealTimers();
    }
  });
});

const runQueuedBuild = async (
  androidVersion: (typeof supportedGappsAndroidVersions)[number],
  outputEntrypoint?: string[],
) => {
  const build = createQueuedBuild(androidVersion, outputEntrypoint);
  await build.service.onModuleInit();
  await nextTurn();
  return build;
};

const createQueuedBuild = (
  androidVersion: (typeof supportedGappsAndroidVersions)[number],
  outputEntrypoint = [
    '/init',
    'qemu=1',
    'androidboot.hardware=redroid',
    'ro.setupwizard.mode=DISABLED',
  ],
) => {
  const baseImage = `redroid/redroid:${androidVersion}.0.0-latest`;
  const baseDigest = `redroid/redroid@sha256:${'a'.repeat(64)}`;
  const rows = new Map<string, ContainerImageBuildJob>();
  const addJob = (id: string) => {
    const row = {
      id,
      status: 'queued',
      buildKind: 'redroid_gapps_patch',
      androidVersion,
      targetImage: `local/redroid-gapps:${androidVersion}`,
      baseImage,
    } as ContainerImageBuildJob;
    rows.set(id, row);
    return row;
  };
  const job = addJob('job-id');
  const rowFor = (id: string) => rows.get(id)!;
  const jobs = {
    failInterruptedJobs: jest.fn(),
    createQueuedJob: jest.fn(async () => addJob('new-job')),
    findNextQueuedGappsJob: jest.fn(async () => {
      const next = [...rows.values()].find(({ status }) => status === 'queued');
      return next ? { ...next } : null;
    }),
    getJob: jest.fn(async (id: string) => ({ ...rowFor(id) })),
    isTerminal: (status: string) => status !== 'queued' && status !== 'running',
    markRunning: jest.fn(async ({ id }: ContainerImageBuildJob) => {
      const row = rowFor(id);
      if (row.status !== 'queued') return false;
      row.status = 'running';
      return true;
    }),
    markCancelled: jest.fn(async ({ id }: ContainerImageBuildJob) => {
      const row = rowFor(id);
      if (row.status === 'queued' || row.status === 'running')
        row.status = 'cancelled';
      return { ...row };
    }),
    updateBuildDetails: jest.fn(),
    appendLog: jest.fn(),
    recordProgress: jest.fn(),
    markSucceeded: jest.fn(async ({ id }: ContainerImageBuildJob) => {
      const row = rowFor(id);
      if (row.status === 'running') row.status = 'succeeded';
      return { ...row };
    }),
    markFailed: jest.fn(async ({ id }: ContainerImageBuildJob) => {
      const row = rowFor(id);
      if (row.status === 'queued' || row.status === 'running')
        row.status = 'failed';
      return { ...row };
    }),
  };
  const command = ['androidboot.use_memfd=true'];
  const context = Readable.from([]);
  const archive = {
    createDirectoryTar: jest.fn<Readable, [string, string]>(() => context),
  };
  const images = {
    pullImage: jest.fn(),
    inspectImage: jest.fn().mockImplementation(async (image: string) =>
      image === baseImage
        ? {
            RepoDigests: [baseDigest],
            Config: {
              Entrypoint: ['/init', 'qemu=1', 'androidboot.hardware=redroid'],
              Cmd: command,
            },
          }
        : {
            Id: 'built-image-id',
            RepoTags: [job.targetImage],
            Config: {
              Entrypoint: outputEntrypoint,
              Cmd: command,
              Labels: requiredRuntimeImageLabels({
                runtimeKind: 'redroid',
                androidVersion,
                architecture: 'amd64',
                gmsMode: 'gapps',
                signatureSpoofing: 'not_applicable',
              }),
            },
          },
    ),
    buildImage: jest.fn(async (request: DockerImageBuildRequest) => {
      request.onProgress?.('Installing payload', 'output');
    }),
  };
  const metadata = { upsert: jest.fn() };
  const workerInventory = {
    hasUnstoppedWorkers: jest.fn().mockResolvedValue(false),
    run: jest.fn(),
  };
  const jobService = jobs as unknown as ContainerImageBuildJobService;
  const admission = new InstanceAdmissionService();
  const lifecycle = new ContainerImageBuildLifecycleService(
    jobService,
    workerInventory,
    admission,
    jobLogRecorder().log,
  );
  const cache = {
    clear: jest.fn(),
    removeTemporary: jest.fn(),
    promote: jest.fn(),
    calculateSha256: jest.fn(),
    findVerified: jest.fn().mockResolvedValue({
      sha256:
        androidVersion === '16'
          ? 'deed618744e094e6180263f6d33f920fa012750c775d52c272a683c719d3c5b9'
          : 'checksum',
      packagePath: '/tmp/payload',
    }),
    retainOnly: jest.fn().mockResolvedValue(undefined),
  };
  const packageWorker = { buildPackage: jest.fn() };
  const packages = {
    extract: () => '/tmp/work',
    validate: () => ({}),
    cleanup: jest.fn().mockResolvedValue(undefined),
  };
  const disk = new FakeHostDisk();
  const service = new ContainerImageGappsBuilderService(
    jobService,
    {
      list: async () => ({ resources: { canBuild: true } }),
      getPreset: (androidVersion: string) =>
        gappsBuilderFor(androidVersion).preset,
    } as never,
    { resolveRevision: () => 'fixture-revision' } as never,
    cache as never,
    packageWorker as never,
    packages as never,
    archive as never,
    images as never,
    metadata as never,
    { assertEnabled: jest.fn() } as never,
    lifecycle,
    admission,
    disk,
  );

  return {
    admission,
    disk,
    service,
    lifecycle,
    addJob,
    packages,
    cache,
    packageWorker,
    workerInventory,
    archive,
    baseDigest,
    context,
    images,
    jobs,
    metadata,
  };
};
