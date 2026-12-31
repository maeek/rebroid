import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { DataSource } from 'typeorm';
import { LibvirtHost } from './libvirt-host.entity';
import { LibvirtHostsRepository } from './libvirt-hosts.repository';
import { openTestDatabase } from '../../database/testing/open-test-database';

describe('LibvirtHostsRepository', () => {
  let db: DataSource;
  let repository: LibvirtHostsRepository;

  beforeEach(async () => {
    db = await openTestDatabase([LibvirtHost]);
    repository = new LibvirtHostsRepository(db.getRepository(LibvirtHost));
  });

  afterEach(async () => {
    await db.destroy();
  });

  it('gives a new agent host an id of its own', async () => {
    const [first, second] = [
      await repository.createAgentHost('Far'),
      await repository.createAgentHost('Far'),
    ];
    expect(first).not.toBe(second);
    expect(await repository.findById(first)).toMatchObject({
      kind: 'agent',
      name: 'Far',
      enabled: true,
    });
  });

  it('keeps the record, its id and the name it was given, when the config turns the host off and on again', async () => {
    const created = await repository.syncLocalHost(true);
    await repository.update('local', { name: 'Basement' });
    expect(await repository.syncLocalHost(false)).toMatchObject({
      id: 'local',
      enabled: false,
    });
    expect(await repository.syncLocalHost(true)).toMatchObject({
      id: 'local',
      name: 'Basement',
      enabled: true,
      createdAt: created?.createdAt,
    });
    expect(await repository.list()).toHaveLength(1);
  });
});
