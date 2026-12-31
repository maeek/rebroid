import { it, expect, vi } from 'vitest';
import {
  diskLowRefusal,
  FakeHostDisk,
} from '../../host-disk/testing/fake-host-disk';
import { InstanceAdmissionService } from '../../instance-admission/instance-admission.service';
import { ContainerImageBuilderService } from './container-image-builder.service';
import type { ContainerImageBuildJob } from '../entities/container-image-build-job.entity';
import type { ContainerImageBuildJobService } from './container-image-build-job.service';
import { ContainerImageBuildLifecycleService } from './container-image-build-lifecycle.service';
import { jobLogRecorder } from '../../job-log/testing/job-log-recorder';

it('fails and releases a Dockerfile build if the initial phase write fails', async () => {
  const job = {
    id: 'job-1',
    status: 'queued',
  } as ContainerImageBuildJob;
  const jobs = {
    createQueuedJob: vi.fn().mockResolvedValue(job),
    getJob: vi.fn().mockResolvedValue(job),
    markRunning: vi.fn().mockResolvedValue(true),
    updateBuildDetails: vi
      .fn()
      .mockRejectedValue(new Error('phase write failed')),
    markFailed: vi.fn(async () => {
      job.status = 'failed';
      return job;
    }),
  } satisfies Partial<ContainerImageBuildJobService>;
  const jobService = jobs as unknown as ContainerImageBuildJobService;
  const lifecycle = new ContainerImageBuildLifecycleService(
    jobService,
    {} as never,
    new InstanceAdmissionService(),
    jobLogRecorder().log,
  );
  const builder = new ContainerImageBuilderService(
    jobService,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    { assertEnabled: vi.fn() } as never,
    lifecycle,
    new InstanceAdmissionService(),
    new FakeHostDisk(),
  );

  await builder.startBuild({
    name: 'Test build',
    targetImage: 'local/target:latest',
    baseImage: 'local/base:latest',
    dockerfile: 'FROM local/base:latest',
  });
  await new Promise<void>((resolve) => setImmediate(resolve));

  expect(jobs.markFailed).toHaveBeenCalledWith(job, 'phase write failed');
  expect(job.status).toBe('failed');
  expect(lifecycle.activeBuildIds()).toEqual([]);
});

it('rejects a digest as a Dockerfile build target before queueing the job', async () => {
  const jobs = { createQueuedJob: vi.fn() };
  const builder = new ContainerImageBuilderService(
    jobs as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    { assertEnabled: vi.fn() } as never,
    {} as never,
    new InstanceAdmissionService(),
    new FakeHostDisk(),
  );
  await expect(
    builder.startBuild({
      name: 'Build',
      targetImage: 'local/target@sha256:' + 'a'.repeat(64),
      baseImage: 'local/base',
      dockerfile: 'FROM local/base',
    }),
  ).rejects.toThrow('writable tag');
  expect(jobs.createQueuedJob).not.toHaveBeenCalled();
});

it('refuses a Dockerfile build with the restore conflict once admission closes', async () => {
  const jobs = { createQueuedJob: vi.fn() };
  const admission = new InstanceAdmissionService();
  const builder = new ContainerImageBuilderService(
    jobs as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    { assertEnabled: vi.fn() } as never,
    {} as never,
    admission,
    new FakeHostDisk(),
  );
  await admission.close();

  await expect(
    builder.startBuild({
      name: 'Build',
      targetImage: 'local/target:latest',
      baseImage: 'local/base:latest',
      dockerfile: 'FROM local/base:latest',
    }),
  ).rejects.toEqual(
    expect.objectContaining({
      response: expect.objectContaining({ code: 'restore_in_progress' }),
    }),
  );
  expect(jobs.createQueuedJob).not.toHaveBeenCalled();
});

it('keeps a Dockerfile build admitted until it finishes, so a restore waits for it', async () => {
  const job = {
    id: 'job-1',
    status: 'queued',
    targetImage: 'local/target:latest',
  } as ContainerImageBuildJob;
  let finishPhase!: () => void;
  const jobs = {
    createQueuedJob: vi.fn().mockResolvedValue(job),
    markRunning: vi.fn().mockResolvedValue(true),
    updateBuildDetails: vi.fn(
      () =>
        new Promise<void>((_resolve, reject) => {
          finishPhase = () => reject(new Error('stopped'));
        }),
    ),
    markFailed: vi.fn().mockResolvedValue(job),
  };
  const admission = new InstanceAdmissionService();
  const lifecycle = new ContainerImageBuildLifecycleService(
    jobs as never,
    {} as never,
    admission,
    jobLogRecorder().log,
  );
  const builder = new ContainerImageBuilderService(
    jobs as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    { assertEnabled: vi.fn() } as never,
    lifecycle,
    admission,
    new FakeHostDisk(),
  );

  await builder.startBuild({
    name: 'Test build',
    targetImage: 'local/target:latest',
    baseImage: 'local/base:latest',
    dockerfile: 'FROM local/base:latest',
  });

  await expect(admission.close({ timeoutMs: 10 })).rejects.toMatchObject({
    pending: ['image build job-1 (local/target:latest)'],
  });
  finishPhase();
  admission.reopen();
  await expect(admission.close({ timeoutMs: 1_000 })).resolves.toBeUndefined();
});

it('refuses a Dockerfile build on a full disk before queueing the job', async () => {
  const jobs = { createQueuedJob: vi.fn() };
  const disk = new FakeHostDisk();
  disk.full = true;
  const builder = new ContainerImageBuilderService(
    jobs as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    { assertEnabled: vi.fn() } as never,
    {} as never,
    new InstanceAdmissionService(),
    disk,
  );

  await expect(
    builder.startBuild({
      name: 'Build',
      targetImage: 'local/target:latest',
      baseImage: 'local/base:latest',
      dockerfile: 'FROM local/base:latest',
    }),
  ).rejects.toEqual(diskLowRefusal);
  expect(jobs.createQueuedJob).not.toHaveBeenCalled();
});
