import { DataSource } from 'typeorm';
import { orchestratorMigrations } from '../../database/migrations';
import { LibvirtHost } from './libvirt-host.entity';
import { LibvirtHostsRepository } from './libvirt-hosts.repository';

describe('LibvirtHostsRepository', () => {
  let db: DataSource;
  let repository: LibvirtHostsRepository;

  beforeEach(async () => {
    db = await new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      migrations: orchestratorMigrations,
      migrationsRun: true,
      entities: [LibvirtHost],
    }).initialize();
    repository = new LibvirtHostsRepository(db.getRepository(LibvirtHost));
  });

  afterEach(async () => {
    await db.destroy();
  });

  it('has a table that matches its entity', async () => {
    const pending = await db.driver.createSchemaBuilder().log();
    expect(pending.upQueries.map(({ query }) => query)).toEqual([]);
  });

  it('creates the local host when the config enables it', async () => {
    expect(await repository.syncLocalHost(true)).toMatchObject({
      id: 'local',
      kind: 'local',
      name: 'This host',
      enabled: true,
      poolSize: 3,
    });
    expect(await repository.list()).toHaveLength(1);
  });

  it('creates nothing while the config leaves the local host off', async () => {
    expect(await repository.syncLocalHost(false)).toBeNull();
    expect(await repository.list()).toEqual([]);
  });

  it('keeps the record, and so the host id, when the config turns the host off and on again', async () => {
    const created = await repository.syncLocalHost(true);
    expect(await repository.syncLocalHost(false)).toMatchObject({
      id: 'local',
      enabled: false,
    });
    expect(await repository.syncLocalHost(true)).toMatchObject({
      id: 'local',
      enabled: true,
      createdAt: created?.createdAt,
    });
    expect(await repository.list()).toHaveLength(1);
  });
});
