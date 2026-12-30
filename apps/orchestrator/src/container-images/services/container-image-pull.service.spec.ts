import { Logger } from '@nestjs/common';
import { pullImageSchema } from '@rebroid/core/contracts/container-images';
import {
  EngineError,
  type EngineErrorKind,
  type EngineImagePull,
  type EnginePorts,
} from '@rebroid/engine-adapter/contracts';
import { RequestRejectedError } from '../../common/errors/request-rejected.error';
import type { DockerHostsPort } from '../../docker/contracts/docker-hosts.port';
import type { DockerImageRuntimePort } from '../../docker/contracts/docker-image-runtime.port';
import type { ImageRegistryService } from '../../docker-maintenance/registry/image-registry.service';
import {
  diskLowRefusal,
  FakeHostDisk,
} from '../../host-disk/testing/fake-host-disk';
import { InstanceAdmissionService } from '../../instance-admission/instance-admission.service';
import { ContainerImagePullService } from './container-image-pull.service';
import { jobLogRecorder } from '../../job-log/testing/job-log-recorder';

// Jest fakes only the global timers.
jest.mock('node:timers/promises', () => ({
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
  const pullImage = jest.fn<
    ReturnType<DockerImageRuntimePort['pullImage']>,
    Parameters<DockerImageRuntimePort['pullImage']>
  >();
  const remote = jest.fn<
    ReturnType<DockerHostsPort['remote']>,
    Parameters<DockerHostsPort['remote']>
  >();
  const admission = new InstanceAdmissionService();
  const disk = new FakeHostDisk();
  const notePull = jest.fn(() => Promise.resolve());
  const { log, jobs } = jobLogRecorder();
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
  );
  return { service, jobs, admission, disk, pullImage, remote, notePull };
};

describe('a pull on the host Rebroid runs on', () => {
  it('is shared while active and reports the last Docker phase until registration finishes', async () => {
    const { service, admission, pullImage, remote, notePull } = setup();
    let finish!: () => void;
    pullImage.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );

    const first = await service.start(localPull);
    expect(first).toMatchObject({ hostId: 'local', phase: 'queued' });
    expect(
      await service.start({ ...localPull, image: 'library/alpine:3' }),
    ).toEqual(first);
    expect(pullImage).toHaveBeenCalledTimes(1);
    expect(pullImage).toHaveBeenCalledWith(
      image,
      undefined,
      expect.any(Function),
    );

    const publishPhase = pullImage.mock.calls[0][2];
    publishPhase?.('contacting-registry');
    expect(service.get(first.id).phase).toBe('contacting-registry');
    publishPhase?.('transferring-layers');
    expect(service.get(first.id).phase).toBe('transferring-layers');
    publishPhase?.('registering');
    expect(service.get(first.id).phase).toBe('registering');

    finish();
    await admission.close();
    expect(service.get(first.id)).toEqual({
      id: first.id,
      image,
      hostId: 'local',
      phase: 'pulled',
    });
    expect(notePull).toHaveBeenCalledWith('local', image);
    expect(remote).not.toHaveBeenCalled();
  });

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

  it('fails with the reason in the log', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockReturnValue();
    const { service, admission, pullImage } = setup();
    pullImage.mockRejectedValue(new Error('No such image.'));

    const job = await service.start(localPull);
    await admission.close();

    expect(service.get(job.id).phase).toBe('failed');
    expect(warn).toHaveBeenCalledWith(
      `Image pull ${job.id} failed: No such image.`,
    );
    warn.mockRestore();
  });

  it('is refused with the restore conflict once admission closes', async () => {
    const { service, admission, pullImage } = setup();
    await admission.close();

    await expect(service.start(localPull)).rejects.toEqual(
      expect.objectContaining({
        response: expect.objectContaining({ code: 'restore_in_progress' }),
      }),
    );
    expect(pullImage).not.toHaveBeenCalled();
  });

  it('stays admitted until it finishes, so a restore waits for it', async () => {
    const { service, admission, pullImage } = setup();
    let finish!: () => void;
    pullImage.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );

    const job = await service.start(localPull);

    await expect(admission.close({ timeoutMs: 10 })).rejects.toMatchObject({
      pending: [`image pull ${job.id} (${image})`],
    });
    finish();
    admission.reopen();
    await expect(
      admission.close({ timeoutMs: 1_000 }),
    ).resolves.toBeUndefined();
  });
});

describe('a pull on another host', () => {
  const setupRemote = () => {
    const world = setup();
    const startPull = jest
      .fn<
        ReturnType<RemoteImages['startPull']>,
        Parameters<RemoteImages['startPull']>
      >()
      .mockResolvedValue({ id: 'pull-1' });
    const pullProgress = jest.fn<
      ReturnType<RemoteImages['pullProgress']>,
      Parameters<RemoteImages['pullProgress']>
    >();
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
  let warn: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    warn = jest.spyOn(Logger.prototype, 'warn').mockReturnValue();
  });
  afterEach(() => {
    warn.mockRestore();
    jest.useRealTimers();
  });

  it('copies the phase every two seconds until the image is pulled', async () => {
    const { service, remote, startPull, pullProgress, answer, pullImage } =
      setupRemote();

    const job = await service.start({
      image: 'library/alpine:3',
      hostId: farHostId,
    });
    expect(job).toEqual({
      id: expect.any(String),
      image,
      hostId: farHostId,
      phase: 'queued',
    });
    expect(remote).toHaveBeenCalledWith(farHostId);
    expect(startPull).toHaveBeenCalledWith(farHostId, image);

    await jest.advanceTimersByTimeAsync(1_999);
    expect(pullProgress).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(pullProgress).toHaveBeenCalledWith(
      { hostId: farHostId, id: 'pull-1' },
      expect.any(AbortSignal),
    );
    expect(service.get(job.id).phase).toBe('contacting-registry');
    answer('transferring-layers');
    await jest.advanceTimersByTimeAsync(2_000);
    expect(service.get(job.id).phase).toBe('transferring-layers');
    answer('pulled');
    await jest.advanceTimersByTimeAsync(2_000);
    expect(service.get(job.id)).toEqual({ ...job, phase: 'pulled' });

    await jest.advanceTimersByTimeAsync(60_000);
    expect(pullProgress).toHaveBeenCalledTimes(3);
    expect(pullImage).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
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

  it('is refused for an unknown host', async () => {
    const { service, remote, startPull } = setupRemote();
    const unknown = new RequestRejectedError(
      'not_found',
      'There is no Docker host with this id.',
    );
    remote.mockImplementation(() => {
      throw unknown;
    });

    await expect(service.start(remotePull)).rejects.toBe(unknown);
    expect(startPull).not.toHaveBeenCalled();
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

  it('is neither refused nor waited for by a restore', async () => {
    const { service, admission } = setupRemote();
    const before = await service.start(remotePull);
    await admission.close();
    const during = await service.start({ image, hostId: otherHostId });

    expect(service.get(before.id).phase).toBe('queued');
    expect(during.phase).toBe('queued');
  });

  it("fails with the host's message on one line of the log", async () => {
    const { service, answer, pullProgress } = setupRemote();
    const job = await service.start(remotePull);

    answer('failed', 'The registry does not\nhave this image.');
    await jest.advanceTimersByTimeAsync(2_000);
    expect(service.get(job.id).phase).toBe('failed');
    expect(warn).toHaveBeenCalledWith(
      `Image pull ${job.id} failed: The registry does not have this image.`,
    );

    await jest.advanceTimersByTimeAsync(60_000);
    expect(pullProgress).toHaveBeenCalledTimes(1);
  });

  it('fails when the agent started again and does not know it', async () => {
    const { service, pullProgress } = setupRemote();
    const job = await service.start(remotePull);

    pullProgress.mockRejectedValue(new EngineError('not-found'));
    await jest.advanceTimersByTimeAsync(2_000);
    expect(service.get(job.id).phase).toBe('failed');
    expect(pullProgress).toHaveBeenCalledTimes(1);
  });

  it.each<EngineErrorKind>(['unavailable', 'timeout', 'connection-lost'])(
    'fails after a minute without an answer (%s)',
    async (kind) => {
      const { service, startPull, pullProgress } = setupRemote();
      const job = await service.start(remotePull);

      pullProgress.mockRejectedValue(new EngineError(kind));
      await jest.advanceTimersByTimeAsync(59_999);
      expect(service.get(job.id).phase).toBe('queued');
      await jest.advanceTimersByTimeAsync(1);
      expect(service.get(job.id).phase).toBe('failed');
      expect(startPull).toHaveBeenCalledTimes(1);
    },
  );

  it('goes on when the host answers again within a minute', async () => {
    const { service, pullProgress, answer } = setupRemote();
    const job = await service.start(remotePull);

    for (let outage = 0; outage < 2; outage += 1) {
      pullProgress.mockRejectedValue(new EngineError('unavailable'));
      await jest.advanceTimersByTimeAsync(50_000);
      answer('transferring-layers');
      await jest.advanceTimersByTimeAsync(2_000);
      expect(service.get(job.id).phase).toBe('transferring-layers');
    }
    answer('pulled');
    await jest.advanceTimersByTimeAsync(2_000);
    expect(service.get(job.id).phase).toBe('pulled');
  });

  it.each<EngineErrorKind>(['connection-lost', 'timeout'])(
    'fails and is not sent again when the answer to its start is lost (%s)',
    async (kind) => {
      const { service, startPull, pullProgress } = setupRemote();
      startPull.mockRejectedValue(new EngineError(kind));

      const job = await service.start(remotePull);
      await jest.advanceTimersByTimeAsync(60_000);

      expect(service.get(job.id).phase).toBe('failed');
      expect(startPull).toHaveBeenCalledTimes(1);
      expect(pullProgress).not.toHaveBeenCalled();
    },
  );

  it('is no longer asked for once Rebroid stops', async () => {
    const { service, pullProgress } = setupRemote();
    await service.start(remotePull);
    await jest.advanceTimersByTimeAsync(2_000);

    service.onModuleDestroy();
    await jest.advanceTimersByTimeAsync(60_000);
    expect(pullProgress).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });
});
