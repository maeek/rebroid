import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { AgentAuthority } from './agent-authority.entity';
import { HostAgent } from './host-agent.entity';
import { HostAgentsRepository } from './host-agents.repository';
import { openTestDatabase } from '../../database/testing/open-test-database';

const minute = 60_000;

describe('HostAgentsRepository', () => {
  let db: DataSource;
  let repository: HostAgentsRepository;

  beforeEach(async () => {
    vi.useFakeTimers();
    db = await openTestDatabase([AgentAuthority, HostAgent]);
    await db.query(
      `INSERT INTO libvirt_hosts (id, kind, name) VALUES ('far', 'agent', 'Far')`,
    );
    repository = new HostAgentsRepository(db.getRepository(HostAgent));
  });

  afterEach(async () => {
    vi.useRealTimers();
    await db.destroy();
  });

  const issue = (secretHash: string, hostId = 'far') =>
    repository.storeToken({
      hostId,
      secretHash,
      expiresAt: new Date(Date.now() + 60 * minute),
    });

  it('knows the name an administrator gave the host of Rebroid itself', async () => {
    const name = () => repository.localHostName();
    expect(await name()).toBeNull();
    await db.query(
      `INSERT INTO libvirt_hosts (id, kind, name) VALUES ('local', 'local', 'This host')`,
    );
    expect(await name()).toBeNull();
    await db.query(
      `UPDATE libvirt_hosts SET name = 'Basement' WHERE id = 'local'`,
    );
    expect(await name()).toBe('Basement');
  });

  it('knows no agent before a token was made', async () => {
    expect(await repository.find('far')).toBeNull();
  });

  it('lets one key use a token, again after a lost reply, and makes it the host’s key', async () => {
    await issue('token');

    expect(await repository.claimToken('token', 'key')).toEqual({
      hostId: 'far',
    });
    expect(await repository.claimToken('token', 'key')).toEqual({
      hostId: 'far',
    });
    expect(await repository.claimToken('token', 'other')).toBeNull();
    expect(await repository.find('far')).toEqual({
      keyHash: null,
      enrolmentKeyHash: 'key',
    });

    await repository.promote('far', 'key');

    expect(await repository.find('far')).toEqual({
      keyHash: 'key',
      enrolmentKeyHash: null,
    });
    expect(await repository.claimToken('token', 'key')).toBeNull();
  });

  it('refuses an unknown and an expired token', async () => {
    await issue('token');
    expect(await repository.claimToken('guess', 'key')).toBeNull();

    vi.advanceTimersByTime(60 * minute);

    expect(await repository.claimToken('token', 'key')).toBeNull();
  });

  it('keeps a claimed key for ten minutes after its token expired', async () => {
    await issue('token');
    await repository.claimToken('token', 'key');

    vi.advanceTimersByTime(70 * minute - 1);
    expect(await repository.find('far')).toMatchObject({
      enrolmentKeyHash: 'key',
    });

    vi.advanceTimersByTime(1);
    expect(await repository.find('far')).toMatchObject({
      enrolmentKeyHash: null,
    });
  });

  it('ends an older token and its claim with a new one, and keeps the host’s key', async () => {
    await issue('first');
    await repository.claimToken('first', 'key');
    await repository.promote('far', 'key');
    await issue('second');
    await repository.claimToken('second', 'stolen');

    await issue('third');

    expect(await repository.claimToken('second', 'stolen')).toBeNull();
    expect(await repository.find('far')).toEqual({
      keyHash: 'key',
      enrolmentKeyHash: null,
    });
    // A claim that ended meanwhile does not become the host's key.
    expect(await repository.promote('far', 'stolen')).toBe(false);
    expect(await repository.find('far')).toMatchObject({ keyHash: 'key' });
  });

  it('turns an SSH host into an agent host with the first use of the key, and not before', async () => {
    await db.query(
      `INSERT INTO libvirt_hosts
         (id, kind, name, address, port, username, pinnedFingerprint, publicKey,
          sealedPrivateKey, pendingPublicKey, pendingSealedPrivateKey, keyAuthorized)
       VALUES ('kvm', 'ssh', 'KVM', 'kvm.example.com', 22, 'root', 'pin', 'key',
               'sealed', 'next', 'sealed-next', 1)`,
    );
    const read = async () =>
      (await db.query(`SELECT * FROM libvirt_hosts WHERE id = 'kvm'`))[0];
    const before = await read();
    await issue('token', 'kvm');
    await repository.claimToken('token', 'key');
    await repository.promote('kvm', 'other');
    expect(await read()).toEqual(before);

    expect(await repository.promote('kvm', 'key')).toBe(true);

    expect(await read()).toEqual({
      ...before,
      kind: 'agent',
      address: null,
      port: null,
      username: null,
      pinnedFingerprint: null,
      publicKey: null,
      sealedPrivateKey: null,
      pendingPublicKey: null,
      pendingSealedPrivateKey: null,
      keyAuthorized: 0,
      updatedAt: expect.any(String),
    });
  });

  it('lists the agent hosts by name, with what their agents serve', async () => {
    await db.query(
      `INSERT INTO libvirt_hosts (id, kind, name, enabled)
       VALUES ('local', 'local', 'This host', 1), ('kvm', 'ssh', 'KVM', 1),
              ('away', 'agent', 'Away', 0)`,
    );
    await issue('token');
    await issue('ssh-token', 'kvm');
    const away = {
      id: 'away',
      name: 'Away',
      enabled: false,
      docker: true,
      services: null,
    };
    const far = { id: 'far', name: 'Far', enabled: true, docker: true };
    expect(await repository.hosts()).toEqual([
      away,
      { ...far, services: null },
    ]);

    await repository.storeServices('far', ['libvirt', 'docker']);
    // A host whose agent was given no token has nothing to store it with.
    await repository.storeServices('away', ['libvirt']);
    // A new token is for the same host, so what it served stays known.
    await issue('next');

    expect(await repository.hosts()).toEqual([
      away,
      { ...far, services: ['libvirt', 'docker'] },
    ]);
  });

  it('drops the authority only when no host has a token or a key', async () => {
    await repository.replaceAuthority(
      { certificate: 'pem', sealedPrivateKey: '{}' },
      { hostId: 'far', secretHash: 'token', expiresAt: new Date() },
    );

    await repository.dropUnusedAuthority();
    expect(await repository.authority()).toMatchObject({ certificate: 'pem' });

    await db.query(`DELETE FROM libvirt_hosts WHERE id = 'far'`);
    await repository.dropUnusedAuthority();
    expect(await repository.authority()).toBeNull();
  });
});
