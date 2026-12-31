import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  OperationDeadline,
  OperationDeadlineExceededError,
} from '../../../common/operation-deadline';
import {
  openFakeEngine,
  randomContainerId,
} from '../../testing/fake-container-engine';
import { DockerContainerLifecycleService } from './docker-container-lifecycle.service';
import {
  DockerRebroidIdentityService,
  ownSurroundings,
} from './docker-rebroid-identity.service';

describe('finding the container that Rebroid runs in', () => {
  let world: Awaited<ReturnType<typeof openFakeEngine>>;
  const id = randomContainerId();

  const surroundings = (inContainer: boolean, mountInfo = '') => {
    vi.spyOn(ownSurroundings, 'inContainer').mockReturnValue(inContainer);
    vi.spyOn(ownSurroundings, 'mountInfo').mockReturnValue(mountInfo);
  };
  const mountInfo = `2010 1998 254:1 /var/lib/docker/containers/${id}/hostname /etc/hostname rw - ext4 /dev/vda1 rw`;
  const identity = (hostname: string, timeoutMs = 2_000) => {
    Object.assign(world.engine, { orchestratorHostname: hostname });
    const service = new DockerRebroidIdentityService(
      world.engine,
      new DockerContainerLifecycleService(world.engine),
      world.config,
    );
    return () => service.read({ deadline: new OperationDeadline(timeoutMs) });
  };

  beforeEach(async () => {
    world = await openFakeEngine();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    world.close();
  });

  it('answers nothing in a container that the engine does not know, and asks again', async () => {
    surroundings(true, mountInfo);
    const read = identity(id.slice(0, 12));

    await expect(read()).resolves.toBeNull();
    world.put({ id, name: 'app' });
    await expect(read()).resolves.toMatchObject({ container: { id } });
  });

  it('needs no container of its own outside of one', async () => {
    surroundings(false);
    await expect(identity('laptop')()).resolves.toMatchObject({
      container: null,
    });
    expect(world.calls).toEqual([]);
  });

  it('does not take a silent engine for a missing container', async () => {
    surroundings(true);
    world.on(/./, () => undefined);
    await expect(identity(id.slice(0, 12), 50)()).rejects.toThrow(
      OperationDeadlineExceededError,
    );
  });

  describe('the running containers that share a mount with it', () => {
    const sharing = (path: string) =>
      new DockerRebroidIdentityService(
        world.engine,
        new DockerContainerLifecycleService(world.engine),
        world.config,
      ).runningContainersSharing(path);

    const volume = (Name: string) => ({
      Type: 'volume' as const,
      Name,
      Destination: `/app/${Name}`,
    });
    const folder = (Source: string) => ({
      Type: 'bind' as const,
      Source,
      Destination: '/app/data',
    });

    beforeEach(() => {
      surroundings(true, mountInfo);
    });

    it('are those with the same folder of the host', async () => {
      world.put({ id, name: 'restore', mounts: [folder('/srv/rebroid')] });
      world.put({ name: 'rebroid', mounts: [folder('/srv/rebroid')] });
      world.put({ name: 'other', mounts: [folder('/srv/other')] });

      await expect(sharing('/app/data/database.sqlite')).resolves.toEqual([
        'rebroid',
      ]);
    });

    it('are none without a mount at the path, or outside of a container', async () => {
      world.put({ id, name: 'restore', mounts: [volume('data')] });
      world.put({ name: 'rebroid', mounts: [volume('data')] });
      await expect(sharing('/app/database/file')).resolves.toEqual([]);

      surroundings(false);
      await expect(sharing('/app/data/file')).resolves.toEqual([]);
    });
  });
});
