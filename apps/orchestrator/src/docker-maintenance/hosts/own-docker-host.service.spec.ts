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
