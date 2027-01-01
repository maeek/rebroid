import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  vi,
  type MockInstance,
} from 'vitest';
import { Logger } from '@nestjs/common';
import { pullImageSchema } from '@rebroid/core/contracts/container-images';
import {
  EngineError,
  type EngineErrorKind,
  type EngineImagePull,
  type EnginePorts,
} from '@rebroid/engine-adapter/contracts';
import type { DockerHostsPort } from '../../docker/contracts/docker-hosts.port';
import type { DockerImageRuntimePort } from '../../docker/contracts/docker-image-runtime.port';
import type { DockerOrdinaryResourcesPort } from '../../docker/contracts/docker-ordinary-resources.port';
import type { ImageRegistryService } from '../../docker-maintenance/registry/image-registry.service';
import {
  diskLowRefusal,
  FakeHostDisk,
} from '../../host-disk/testing/fake-host-disk';
import { InstanceAdmissionService } from '../../instance-admission/instance-admission.service';
import { ContainerImagePullService } from './container-image-pull.service';
import { jobLogRecorder } from '../../job-log/testing/job-log-recorder';

// Jest fakes only the global timers.
vi.mock('node:timers/promises', () => ({
  setTimeout: (
    ms: number,
    value: unknown,
    { signal }: { signal: AbortSignal },
  ) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => resolve(value), ms);
      const abort = () => {
        clearTimeout(timer);
        reject(new Error('Aborted.', { cause: signal.reason }));
      };
      if (signal.aborted) abort();
      else signal.addEventListener('abort', abort, { once: true });
    }),
}));

const image = 'docker.io/library/alpine:3';
const farHostId = '6c0f3cb4-3c43-4b4f-9a43-58e0ad7b4f10';
const otherHostId = '0b8f8c1e-54c5-4d0f-8a35-1f3f3c1f7a11';
const localPull = pullImageSchema.parse({ image });
const remotePull = { image, hostId: farHostId };

type RemoteImages = Pick<EnginePorts['images'], 'startPull' | 'pullProgress'>;

const setup = () => {
  const pullImage = vi.fn<DockerImageRuntimePort['pullImage']>();
  const remote = vi.fn<DockerHostsPort['remote']>();
  const admission = new InstanceAdmissionService();
  const disk = new FakeHostDisk();
  const notePull = vi.fn(() => Promise.resolve());
  const { log, jobs } = jobLogRecorder();
  const assertImageName = vi.fn();
  const service = new ContainerImagePullService(
    { pullImage } as unknown as DockerImageRuntimePort,
    {
      getSettings: () => Promise.resolve({ dockerImageRegistry: 'docker.io' }),
    },
    admission,
    {
      list: () => Promise.resolve([{ id: farHostId, name: 'far' }]),
      remote,
    } as unknown as DockerHostsPort,
    disk,
    { notePull } as unknown as ImageRegistryService,
    log,
    { assertImageName } as unknown as DockerOrdinaryResourcesPort,
  );
  return {
    assertImageName,
    service,
    jobs,
    admission,
    disk,
    pullImage,
    remote,
    notePull,
  };
};

describe('a pull on the host Rebroid runs on', () => {
  it('is refused on a full disk, but not a request for one that is active', async () => {
    const { service, disk, pullImage, remote } = setup();
    pullImage.mockReturnValue(new Promise(() => undefined));
    disk.full = true;
    await expect(service.start(localPull)).rejects.toEqual(diskLowRefusal);
    expect(pullImage).not.toHaveBeenCalled();

    disk.full = false;
    const [first, second] = await Promise.all([
      service.start(localPull),
      service.start(localPull),
    ]);
    expect(second).toEqual(first);
    disk.full = true;
    await expect(service.start(localPull)).resolves.toEqual(first);
    expect(pullImage).toHaveBeenCalledTimes(1);

    // Another host has a disk of its own.
    remote.mockReturnValue({
      ports: { images: { startPull: () => new Promise(() => undefined) } },
    } as never);
    await expect(service.start(remotePull)).resolves.toMatchObject({
      hostId: farHostId,
    });
  });
});

it('asks for an API token whether the full name is one of Rebroid itself', async () => {
  const { service, assertImageName, pullImage } = setup();
  pullImage.mockReturnValue(new Promise(() => undefined));
  const own = pullImageSchema.parse({ image: 'rebroid/app:latest' });
  await service.start(own);
  expect(assertImageName).not.toHaveBeenCalled();
  assertImageName.mockImplementation(() => {
    throw new Error('refused');
  });
  await expect(service.start(own, { byApiToken: true })).rejects.toThrow(
    'refused',
  );
  expect(assertImageName).toHaveBeenCalledWith('docker.io/rebroid/app:latest');
  expect(pullImage).toHaveBeenCalledTimes(1);
});

describe('a pull on another host', () => {
  const setupRemote = () => {
    const world = setup();
    const startPull = vi
      .fn<RemoteImages['startPull']>()
      .mockResolvedValue({ id: 'pull-1' });
    const pullProgress = vi.fn<RemoteImages['pullProgress']>();
    const answer = (
      phase: EngineImagePull['phase'],
      message: string | null = null,
    ) =>
      pullProgress.mockResolvedValue({ id: 'pull-1', image, phase, message });
    answer('contacting-registry');
    world.remote.mockReturnValue({
      ports: { images: { startPull, pullProgress } },
    } as unknown as ReturnType<DockerHostsPort['remote']>);
    return { ...world, startPull, pullProgress, answer };
  };
  let warn: MockInstance;

  beforeEach(() => {
    vi.useFakeTimers();
    warn = vi.spyOn(Logger.prototype, 'warn').mockReturnValue();
  });
  afterEach(() => {
    warn.mockRestore();
  });

  it('is joined by host and image together', async () => {
    const { service, startPull, pullImage } = setupRemote();
    pullImage.mockReturnValue(new Promise(() => undefined));

    const far = await service.start(remotePull);
    const other = await service.start({ image, hostId: otherHostId });
    const local = await service.start(localPull);
    expect(new Set([far.id, other.id, local.id]).size).toBe(3);

    expect((await service.start(remotePull)).id).toBe(far.id);
    expect(startPull.mock.calls).toEqual([
      [farHostId, image],
      [otherHostId, image],
    ]);
  });

  it('counts towards the active pulls of every host', async () => {
    const { service } = setupRemote();
    for (let index = 0; index < 32; index += 1)
      await service.start({ image: `alpine:${index}`, hostId: farHostId });

    const refusal = { rejection: 'unavailable' };
    await expect(
      service.start({ image, hostId: otherHostId }),
    ).rejects.toMatchObject(refusal);
    await expect(service.start(localPull)).rejects.toMatchObject(refusal);
  });

  it("fails with the host's message on one line of the log", async () => {
    const { service, answer, pullProgress } = setupRemote();
    const job = await service.start(remotePull);

    answer('failed', 'The registry does not\nhave this image.');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(service.get(job.id).phase).toBe('failed');
    expect(warn).toHaveBeenCalledWith(
      `Image pull ${job.id} failed: The registry does not have this image.`,
    );

    await vi.advanceTimersByTimeAsync(60_000);
    expect(pullProgress).toHaveBeenCalledTimes(1);
  });

  it('fails when the agent started again and does not know it', async () => {
    const { service, pullProgress } = setupRemote();
    const job = await service.start(remotePull);

    pullProgress.mockRejectedValue(new EngineError('not-found'));
    await vi.advanceTimersByTimeAsync(2_000);
    expect(service.get(job.id).phase).toBe('failed');
    expect(pullProgress).toHaveBeenCalledTimes(1);
  });

  it.each<EngineErrorKind>(['unavailable', 'timeout', 'connection-lost'])(
    'fails after a minute without an answer (%s)',
    async (kind) => {
      const { service, startPull, pullProgress } = setupRemote();
      const job = await service.start(remotePull);

      pullProgress.mockRejectedValue(new EngineError(kind));
      await vi.advanceTimersByTimeAsync(59_999);
      expect(service.get(job.id).phase).toBe('queued');
      await vi.advanceTimersByTimeAsync(1);
      expect(service.get(job.id).phase).toBe('failed');
      expect(startPull).toHaveBeenCalledTimes(1);
    },
  );

  it('goes on when the host answers again within a minute', async () => {
    const { service, pullProgress, answer } = setupRemote();
    const job = await service.start(remotePull);

    for (let outage = 0; outage < 2; outage += 1) {
      pullProgress.mockRejectedValue(new EngineError('unavailable'));
      await vi.advanceTimersByTimeAsync(50_000);
      answer('transferring-layers');
      await vi.advanceTimersByTimeAsync(2_000);
      expect(service.get(job.id).phase).toBe('transferring-layers');
    }
    answer('pulled');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(service.get(job.id).phase).toBe('pulled');
  });
});
