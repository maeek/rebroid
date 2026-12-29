import { automaticUpdateSchema } from '@rebroid/core/contracts/docker';
import { EngineError } from '@rebroid/engine-adapter/contracts';
import { fakeContainer, fakeId } from '@rebroid/engine-adapter/testing';
import type { DataSource } from 'typeorm';
import { RequestRejectedError } from '../../common/errors/request-rejected.error';
import { openTestDatabase } from '../../database/testing/open-test-database';
import type { DockerPlatformContainersPort } from '../../docker/contracts/docker-platform-containers.port';
import { farHostId, openRemoteHost } from '../hosts/testing/remote-host';
import { AutomaticUpdateSettingsService } from './automatic-update-settings.service';
import { AutomaticUpdatesRepository } from './automatic-updates.repository';
import { ContainerAutomaticUpdate } from './container-automatic-update.entity';

const on = { enabled: true, delayDays: 3 };
const off = { enabled: false, delayDays: 3 };

describe(AutomaticUpdateSettingsService.name, () => {
  let db: DataSource;
  let far: ReturnType<typeof openRemoteHost>;
  let repository: AutomaticUpdatesRepository;
  let own: { id: string; names: string[] };
  let inspect: object;
  let containers: Record<string, jest.Mock>;
  let service: AutomaticUpdateSettingsService;

  beforeEach(async () => {
    db = await openTestDatabase([ContainerAutomaticUpdate]);
    far = openRemoteHost();
    repository = new AutomaticUpdatesRepository(
      db.getRepository(ContainerAutomaticUpdate),
    );
    own = { id: 'one', names: ['shop/db', 'web'] };
    inspect = { Config: { Image: 'nginx:1' }, HostConfig: {} };
    containers = {
      ordinaryContainer: jest.fn(async () => 'one'),
      getPlatformContainerDetails: jest.fn(async () => ({
        container: own,
        inspect,
      })),
      listPlatformContainers: jest.fn(async () => [own]),
    };
    service = new AutomaticUpdateSettingsService(
      repository,
      containers as unknown as DockerPlatformContainersPort,
      far.hosts,
    );
  });

  afterEach(() => db.destroy());

  const stored = async (hostId = farHostId) =>
    (await repository.ofHost(hostId)).map(({ containerName, enabled }) => [
      containerName,
      enabled,
    ]);

  it('has a table that matches its entity', async () => {
    const pending = await db.driver.createSchemaBuilder().log();
    const own = pending.upQueries.filter(({ query }) =>
      query.includes('container_automatic_updates'),
    );
    expect(own).toEqual([]);
  });

  it('is off until somebody turns it on, and keeps what is set', async () => {
    const rows = [{ id: 'one', names: ['db'] }];
    await expect(service.withAutomatic(farHostId, rows)).resolves.toEqual([
      { ...rows[0], automaticUpdate: false },
    ]);
    const details = { container: rows[0] };
    await expect(service.withSetting(farHostId, details)).resolves.toEqual({
      ...details,
      automaticUpdate: null,
    });

    const view = await service.set(farHostId, 'db', on);
    expect(automaticUpdateSchema.parse(view)).toEqual(view);
    expect(view).toEqual({
      ...on,
      checkedAt: null,
      result: null,
      message: null,
    });
    await expect(service.withAutomatic(farHostId, rows)).resolves.toMatchObject(
      [{ automaticUpdate: true }],
    );
    // The same name on another host is another container.
    await expect(service.withAutomatic('local', rows)).resolves.toMatchObject([
      { automaticUpdate: false },
    ]);
    await expect(
      service.withSetting(farHostId, details),
    ).resolves.toMatchObject({ automaticUpdate: on });
  });

  it('stores the own name of a container and not that of a link', async () => {
    await service.set('local', 'one', on);
    expect(await stored('local')).toEqual([['web', true]]);
  });

  it('keeps an image that did not work when it is turned off and on', async () => {
    await service.set(farHostId, 'db', on);
    const key = { hostId: farHostId, containerName: 'db' };
    await repository.note(key, {
      attemptedDigest: 'bad',
      result: 'rolled-back',
    });
    await service.set(farHostId, 'db', off);
    await expect(service.set(farHostId, 'db', on)).resolves.toMatchObject({
      result: 'rolled-back',
    });
    await expect(repository.find(key)).resolves.toMatchObject({
      attemptedDigest: 'bad',
    });
  });

  it.each([
    ['guarded', /./],
    ['device', /belongs to a machine/],
    ['pinned', /one exact image/],
    ['short-lived', /removed when it stops/],
    ['service', /Docker Swarm/],
  ])('says why %s cannot be updated by itself', async (name, reason) => {
    const { state } = far;
    const add = (changes: {
      name: string;
      image?: string;
      labels?: Record<string, string>;
    }) => {
      const container = fakeContainer({ image: 'nginx:1', ...changes });
      state.containers.push(container);
      return container;
    };
    add({ name: 'pinned', image: `nginx@sha256:${'0'.repeat(64)}` });
    add({ name: 'short-lived' }).HostConfig.AutoRemove = true;
    add({
      name: 'service',
      labels: { 'com.docker.swarm.service.id': 'web' },
    });
    await expect(service.set(farHostId, name, on)).rejects.toMatchObject({
      rejection: 'conflict',
      code: 'docker_change_failed',
      message: expect.stringMatching(reason) as string,
    });
    expect(await stored()).toEqual([]);
    // Whatever became of it since, it can be turned off.
    await expect(service.set(farHostId, name, off)).resolves.toMatchObject(off);
  });

  it("refuses Rebroid's own and those of machines on its own host", async () => {
    const message = 'This container belongs to Rebroid.';
    containers.ordinaryContainer.mockRejectedValue(
      new RequestRejectedError('conflict', message),
    );
    await expect(service.set('local', 'one', on)).rejects.toMatchObject({
      code: 'docker_change_failed',
      message,
    });
    expect(await stored('local')).toEqual([]);
  });

  it('follows a rename and drops what was kept under the new name', async () => {
    await service.set(farHostId, 'db', on);
    await service.set(farHostId, 'web', off);
    const rename = jest.fn(async () => 'done');
    await expect(
      service.whileRenaming(farHostId, fakeId('db'), 'web', rename),
    ).resolves.toBe('done');
    expect(await stored()).toEqual([['web', true]]);
  });

  it('changes nothing when the rename or the removal failed', async () => {
    await service.set(farHostId, 'db', on);
    const refuse = () => Promise.reject(new Error('No.'));
    await expect(
      service.whileRenaming(farHostId, 'db', 'shop', refuse),
    ).rejects.toThrow('No.');
    await expect(
      service.whileRemoving(farHostId, 'db', refuse),
    ).rejects.toThrow('No.');
    expect(await stored()).toEqual([['db', true]]);
  });

  it('goes away with a container, and no change waits for a list that fails', async () => {
    await service.set(farHostId, 'db', on);
    const remove = jest.fn(async () => undefined);
    far.engine.fail('containers.list', new EngineError('unavailable'));
    await service.whileRemoving(farHostId, 'db', remove);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(await stored()).toEqual([['db', true]]);
  });

  it('forgets a removed container and one whose name a copy takes', async () => {
    await service.set(farHostId, 'db', on);
    await service.set(farHostId, 'web', on);
    await service.whileRemoving(farHostId, 'db', async () => undefined);
    await service.forget(farHostId, 'web');
    expect(await stored()).toEqual([]);
  });
});
