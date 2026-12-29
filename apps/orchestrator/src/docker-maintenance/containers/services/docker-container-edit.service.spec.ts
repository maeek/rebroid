import {
  containerCopySchema,
  containerSettingsSchema,
} from '@rebroid/core/contracts/docker';
import {
  EngineError,
  LOCAL_ENGINE_HOST,
} from '@rebroid/engine-adapter/contracts';
import { fakeId } from '@rebroid/engine-adapter/testing';
import { RequestRejectedError } from '../../../common/errors/request-rejected.error';
import type { DockerPlatformContainersPort } from '../../../docker/contracts/docker-platform-containers.port';
import type { InstanceAdmissionPort } from '../../../instance-admission/contracts/instance-admission.port';
import type { AutomaticUpdateSettingsService } from '../../automatic-updates/automatic-update-settings.service';
import { farHostId, openRemoteHost } from '../../hosts/testing/remote-host';
import { DockerContainerEditService } from './docker-container-edit.service';
import type { DockerContainerUpdateService } from './docker-container-update.service';

const local = LOCAL_ENGINE_HOST;
const changes = { env: { set: { TZ: 'UTC' }, remove: [] } };
const edit = { changes, acceptNewImage: false };
const copy = { ...edit, name: 'db-2', start: true };

const setup = () => {
  const far = openRemoteHost();
  const containers = {
    startPlatformContainerEdit: jest.fn(async () => ({ id: 'job' })),
    copyPlatformContainer: jest.fn(async () => ({ id: 'new', leftOut: [] })),
  };
  const admission = {
    admit: jest.fn((_work: string, operation: () => Promise<unknown>) =>
      operation(),
    ),
  };
  const trackUntilEnded = jest.fn();
  const forget = jest.fn();
  const service = new DockerContainerEditService(
    containers as unknown as DockerPlatformContainersPort,
    far.hosts,
    admission as unknown as InstanceAdmissionPort,
    { trackUntilEnded } as unknown as DockerContainerUpdateService,
    { forget } as unknown as AutomaticUpdateSettingsService,
  );
  return { ...far, containers, admission, trackUntilEnded, forget, service };
};

describe(DockerContainerEditService.name, () => {
  it('starts an edit on its own host that a restore waits for', async () => {
    const { service, containers, admission, trackUntilEnded } = setup();
    await expect(
      service.start(local, { containerId: 'db', ...edit }),
    ).resolves.toEqual({ id: 'job' });
    expect(containers.startPlatformContainerEdit).toHaveBeenCalledWith(
      'db',
      edit,
    );
    expect(admission.admit).toHaveBeenCalledTimes(1);
    expect(trackUntilEnded).toHaveBeenCalledWith('job');
  });

  it('neither edits nor copies while a restore runs', async () => {
    const { service, containers, admission } = setup();
    admission.admit.mockRejectedValue(new Error('A restore runs.'));
    await expect(
      service.start(local, { containerId: 'db', ...edit }),
    ).rejects.toThrow('A restore runs.');
    await expect(service.copy(local, 'db', copy)).rejects.toThrow(
      'A restore runs.',
    );
    expect(containers.startPlatformContainerEdit).not.toHaveBeenCalled();
    expect(containers.copyPlatformContainer).not.toHaveBeenCalled();
  });

  it('does not update a copy because an earlier container of its name was', async () => {
    const { service, forget } = setup();
    await service.copy(local, 'db', copy);
    expect(forget).toHaveBeenCalledWith(local, 'db-2');
    forget.mockClear();
    await expect(
      service.copy(farHostId, 'db', { ...copy, name: 'web' }),
    ).rejects.toThrow();
    expect(forget).not.toHaveBeenCalled();
  });

  it('asks the agent of another host, in the shapes of the contract', async () => {
    const { service, state, admission, trackUntilEnded } = setup();
    const settings = await service.settings(farHostId, 'db');
    expect(containerSettingsSchema.parse(settings)).toEqual(settings);
    expect(settings.values).toMatchObject({ name: 'db', env: [] });

    const copied = await service.copy(farHostId, 'db', {
      ...copy,
      changes: { ports: [] },
    });
    expect(containerCopySchema.parse(copied)).toEqual(copied);
    expect(state.container('db-2').Id).toBe(copied.id);

    await service.start(farHostId, { containerId: 'db', ...edit });
    expect(state.container('db').Id).not.toBe(fakeId('db'));
    expect(state.container('db').Config.Env).toEqual(['TZ=UTC']);
    expect(admission.admit).not.toHaveBeenCalled();
    expect(trackUntilEnded).not.toHaveBeenCalled();
  });

  it('shows why something was refused, on every host', async () => {
    const { service, containers } = setup();
    const message = 'Another container already has this name.';
    await expect(
      service.copy(farHostId, 'db', { ...copy, name: 'web' }),
    ).rejects.toMatchObject({ code: 'docker_change_failed', message });
    containers.copyPlatformContainer.mockRejectedValue(
      new RequestRejectedError('conflict', message),
    );
    await expect(service.copy(local, 'db', copy)).rejects.toMatchObject({
      code: 'docker_change_failed',
      message,
    });
  });

  it('says that a lost change may have been made, and sends it once', async () => {
    const { service, engine, callsOf } = setup();
    for (const [method, change] of [
      [
        'containers.startEdit',
        () => service.start(farHostId, { containerId: 'db', ...edit }),
      ],
      ['containers.copy', () => service.copy(farHostId, 'db', copy)],
    ] as const) {
      engine.fail(method, new EngineError('connection-lost'));
      await expect(change()).rejects.toMatchObject({
        rejection: 'unavailable',
        message: expect.stringContaining('may have been made') as string,
      });
      expect(callsOf(method)).toBe(1);
    }
  });

  it('knows no host that was removed', async () => {
    const { service } = setup();
    await expect(service.settings('unknown', 'db')).rejects.toMatchObject({
      rejection: 'not_found',
    });
  });
});
