import { InstanceAdmissionService } from '../../instance-admission/instance-admission.service';
import type { DockerImageRuntimePort } from '../../docker/contracts/docker-image-runtime.port';
import type { ContainerImageRegistrySettings } from '../../settings/contracts/settings-ports';
import { ContainerImagePullService } from './container-image-pull.service';

it('shares active pulls and reports the last Docker phase until registration finishes', async () => {
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const pullImage = jest
    .fn<
      ReturnType<DockerImageRuntimePort['pullImage']>,
      Parameters<DockerImageRuntimePort['pullImage']>
    >()
    .mockReturnValue(finished);
  const service = new ContainerImagePullService(
    { pullImage } as unknown as DockerImageRuntimePort,
    {
      getSettings: () => Promise.resolve({ dockerImageRegistry: 'docker.io' }),
    } satisfies ContainerImageRegistrySettings,
    new InstanceAdmissionService(),
  );

  const first = await service.start('docker.io/library/alpine:3');
  expect(first.phase).toBe('queued');
  const synchronous = service.pull('library/alpine:3');
  expect(await service.start('docker.io/library/alpine:3')).toEqual(first);
  expect(pullImage).toHaveBeenCalledTimes(1);

  const publishPhase = pullImage.mock.calls[0][2];
  publishPhase?.('contacting-registry');
  expect(service.get(first.id).phase).toBe('contacting-registry');
  publishPhase?.('transferring-layers');
  expect(service.get(first.id).phase).toBe('transferring-layers');
  publishPhase?.('registering');
  expect(service.get(first.id).phase).toBe('registering');

  finish();
  await expect(synchronous).resolves.toEqual({
    image: 'docker.io/library/alpine:3',
    status: 'pulled',
  });
  expect(service.get(first.id).phase).toBe('pulled');
});

it('refuses image pulls with the restore conflict once admission closes', async () => {
  const pullImage = jest.fn();
  const admission = new InstanceAdmissionService();
  const service = new ContainerImagePullService(
    { pullImage } as unknown as DockerImageRuntimePort,
    {
      getSettings: () => Promise.resolve({ dockerImageRegistry: 'docker.io' }),
    } satisfies ContainerImageRegistrySettings,
    admission,
  );
  await admission.close();
  const restoreConflict = expect.objectContaining({
    response: expect.objectContaining({ code: 'restore_in_progress' }),
  });

  await expect(service.start('library/alpine:3')).rejects.toEqual(
    restoreConflict,
  );
  await expect(service.pull('library/alpine:3')).rejects.toEqual(
    restoreConflict,
  );
  expect(pullImage).not.toHaveBeenCalled();
});

it('keeps a started image pull admitted until it finishes, so a restore waits for it', async () => {
  let finish!: () => void;
  const pullImage = jest.fn(
    () => new Promise<void>((resolve) => (finish = resolve)),
  );
  const admission = new InstanceAdmissionService();
  const service = new ContainerImagePullService(
    { pullImage } as unknown as DockerImageRuntimePort,
    {
      getSettings: () => Promise.resolve({ dockerImageRegistry: 'docker.io' }),
    } satisfies ContainerImageRegistrySettings,
    admission,
  );

  const job = await service.start('docker.io/library/alpine:3');

  await expect(admission.close({ timeoutMs: 10 })).rejects.toMatchObject({
    pending: [`image pull ${job.id} (docker.io/library/alpine:3)`],
  });
  finish();
  admission.reopen();
  await expect(admission.close({ timeoutMs: 1_000 })).resolves.toBeUndefined();
});
