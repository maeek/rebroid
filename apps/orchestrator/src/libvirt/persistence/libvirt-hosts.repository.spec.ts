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

  it('has a table that matches its entity', async () => {
    const pending = await db.driver.createSchemaBuilder().log();
    expect(pending.upQueries.map(({ query }) => query)).toEqual([]);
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

  it('stores that a host is there for its Docker alone', async () => {
    const id = await repository.createAgentHost('Far', false);
    expect(await repository.findById(id)).toMatchObject({
      virtualMachines: false,
      docker: true,
    });
  });

  it('gives each new host a colour that no other has', async () => {
    await repository.syncLocalHost(true);
    await repository.createAgentHost('Far');
    const removed = await repository.createAgentHost('Gone');
    await repository.createAgentHost('Near');
    await repository.remove(removed);
    await repository.createAgentHost('New');
    const colors = (await repository.list()).map(({ name, color }) => [
      name,
      color,
    ]);
    expect(Object.fromEntries(colors)).toEqual({
      'This host': 'blue',
      Far: 'orange',
      Near: 'teal',
      New: 'violet',
    });
  });

  it('creates the local host when the config enables it', async () => {
    expect(await repository.syncLocalHost(true)).toMatchObject({
      id: 'local',
      kind: 'local',
      name: 'This host',
      enabled: true,
    });
    expect(await repository.list()).toHaveLength(1);
  });

  it('creates nothing while the config leaves the local host off', async () => {
    expect(await repository.syncLocalHost(false)).toBeNull();
    expect(await repository.list()).toEqual([]);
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

  describe('an SSH host', () => {
    const add = () =>
      repository.createSshHost({
        id: 'kvm',
        name: 'KVM',
        address: 'kvm.example.com',
        port: 2222,
        username: 'root',
        pinnedFingerprint: null,
        publicKey: 'first',
        sealedPrivateKey: 'sealed-first',
      });

    it('keeps where it is and its key', async () => {
      await add();
      expect(await repository.findById('kvm')).toMatchObject({
        kind: 'ssh',
        enabled: true,
        address: 'kvm.example.com',
        port: 2222,
        publicKey: 'first',
        pendingPublicKey: null,
        keyAuthorized: false,
      });
    });

    it('pins the first fingerprint only', async () => {
      await add();
      expect(await repository.pinFingerprintIfUnset('kvm', 'one')).toBe('one');
      expect(await repository.pinFingerprintIfUnset('kvm', 'two')).toBe('one');
    });

    it('makes a pending key current only while it is the one that connected', async () => {
      await add();
      await repository.setPendingKey('kvm', 'second', 'sealed-second');
      await repository.setPendingKey('kvm', 'third', 'sealed-third');

      await repository.promotePendingKey('kvm', 'sealed-second');
      expect(await repository.findById('kvm')).toMatchObject({
        publicKey: 'first',
        pendingPublicKey: 'third',
      });

      await repository.promotePendingKey('kvm', 'sealed-third');
      expect(await repository.findById('kvm')).toMatchObject({
        publicKey: 'third',
        sealedPrivateKey: 'sealed-third',
        pendingPublicKey: null,
        pendingSealedPrivateKey: null,
      });
    });

    it('gets nothing back once it has turned into an agent host', async () => {
      const id = await repository.createAgentHost('Far');
      await repository.updateSshHost(id, { address: 'kvm.example.com' });
      await repository.pinFingerprintIfUnset(id, 'one');
      await repository.setPendingKey(id, 'second', 'sealed-second');
      await repository.markKeyAuthorized(id);

      expect(await repository.findById(id)).toMatchObject({
        kind: 'agent',
        address: null,
        pinnedFingerprint: null,
        pendingPublicKey: null,
        keyAuthorized: false,
      });
    });
  });
});
