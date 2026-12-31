import { describe, it, expect, vi } from 'vitest';
import { RequestRejectedError } from '../../common/errors/request-rejected.error';
import { explainedChange } from '../../docker/contracts/docker-hosts.port';
import { OwnDockerHostService } from './own-docker-host.service';
import { openOwnHost } from './testing/own-docker-host';

const edit = {
  changes: { env: { set: { TZ: 'UTC' }, remove: [] } },
  acceptNewImage: false,
};
const copy = { ...edit, name: 'db-2', start: true };

const setup = () => {
  const containers = {
    startPlatformContainerEdit: vi.fn(async () => ({ id: 'job' })),
    startPlatformContainerUpdate: vi.fn(async () => ({ id: 'job' })),
    copyPlatformContainer: vi.fn(async () => ({ id: 'new', leftOut: [] })),
    getPlatformContainerUpdate: vi.fn(async () => ({ phase: 'updated' })),
  };
  return { containers, ...openOwnHost(containers) };
};

describe(OwnDockerHostService.name, () => {
  it('starts an edit that a restore waits for', async () => {
    const { host, containers, admission } = setup();
    await expect(host.containers.startEdit('db', edit)).resolves.toEqual({
      id: 'job',
    });
    expect(containers.startPlatformContainerEdit).toHaveBeenCalledWith(
      'db',
      edit,
    );
    expect(admission.admit).toHaveBeenCalledTimes(1);
    expect(admission.track).toHaveBeenCalledWith(
      'upload',
      'container update job',
      expect.any(Promise),
    );
    await admission.track.mock.calls[0][2];
    expect(containers.getPlatformContainerUpdate).toHaveBeenCalledWith('job');
  });

  it('neither edits, copies nor updates while a restore runs', async () => {
    const { host, containers, admission } = setup();
    admission.admit.mockRejectedValue(new Error('A restore runs.'));
    for (const change of [
      () => host.containers.startEdit('db', edit),
      () => host.containers.copy('db', copy),
      () => host.containers.startUpdate('db'),
    ])
      await expect(change()).rejects.toThrow('A restore runs.');
    expect(containers.startPlatformContainerEdit).not.toHaveBeenCalled();
    expect(containers.copyPlatformContainer).not.toHaveBeenCalled();
    expect(containers.startPlatformContainerUpdate).not.toHaveBeenCalled();
  });

  it('pulls nothing onto a full disk', async () => {
    const { host, containers, admission, disk } = setup();
    disk.assertRoom.mockRejectedValue(new Error('The disk is full.'));
    await expect(host.containers.startUpdate('db')).rejects.toThrow(
      'The disk is full.',
    );
    expect(containers.startPlatformContainerUpdate).not.toHaveBeenCalled();
    expect(admission.track).not.toHaveBeenCalled();
  });

  it('shows why something was refused', async () => {
    const { host, containers } = setup();
    const message = 'Another container already has this name.';
    containers.copyPlatformContainer.mockRejectedValue(
      new RequestRejectedError('conflict', message),
    );
    await expect(
      explainedChange(host.containers.copy('db', copy)),
    ).rejects.toMatchObject({ code: 'docker_change_failed', message });
  });
});
