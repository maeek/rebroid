import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { LibvirtAdapterError } from '@rebroid/libvirt-adapter/contracts';
import { createSshLibvirt } from '@rebroid/libvirt-adapter/ssh';
import { FakeSshd } from '@rebroid/libvirt-adapter/testing';
import type { DataSource } from 'typeorm';
import type { SshHostInput } from '../contracts/ssh-host';
import { LibvirtHost } from '../persistence/libvirt-host.entity';
import { LibvirtHostsRepository } from '../persistence/libvirt-hosts.repository';
import { HostKeyPins } from './host-key-pins';
import { HostPrivateKeys } from './host-private-keys';
import { LibvirtHostsService } from './libvirt-hosts.service';
import { sshAddressOf, sshHostKeys } from './ssh-host-keys';
import { setWorkflowKeyring } from '../../database/workflow-keyring';
import { openTestDatabase } from '../../database/testing/open-test-database';

const KEYRING = 'a'.repeat(64);
const FIRST_KEY = `SHA256:${'B'.repeat(43)}`;
const SECOND_KEY = `SHA256:${'C'.repeat(43)}`;

const hostInput = {
  name: 'KVM 1',
  address: 'kvm1.example.com',
  username: 'root',
};

/** Adds a host; the answer with its key, as one object. */
const create = async (service: LibvirtHostsService, input: SshHostInput) => {
  const { host, publicKey } = await service.createSshHost(input);
  return { ...host, ...publicKey };
};

const opened: Array<{ service: LibvirtHostsService; db: DataSource }> = [];

const setup = async () => {
  const db = await openTestDatabase([LibvirtHost]);
  const repository = new LibvirtHostsRepository(db.getRepository(LibvirtHost));
  const keys = new HostPrivateKeys();
  const pins = new HostKeyPins(repository);
  const sshd = new FakeSshd(FIRST_KEY);
  const features = {
    isEnabled: () => true,
    subscribe: () => () => undefined,
  };
  const agents = {
    accept: vi.fn(() => vi.fn()),
    consumer: vi.fn(),
    hosts: () => [],
    localHostName: () => null,
    subscribeHosts: () => () => undefined,
    hostsChanged: async () => undefined,
    connectedAgent: () => null,
    openEnrolment: () => null,
    issueToken: vi.fn(),
    hostRemoved: vi.fn(async () => undefined),
    close: async () => undefined,
  };
  const metrics = { hostState: vi.fn(), forget: vi.fn() };
  const service = new LibvirtHostsService(
    { get: () => false } as never,
    repository,
    features as never,
    metrics as never,
    agents,
    (record) =>
      createSshLibvirt({
        hostId: record.id,
        address: sshAddressOf(record),
        keys: sshHostKeys(record, { repository, pins, privateKeys: keys }),
        openers: sshd.openers,
      }),
    keys,
    pins,
  );
  opened.push({ service, db });
  await service.onApplicationBootstrap();
  /** Runs the first attempt and, if it failed, the first retry. */
  const settle = () => vi.advanceTimersByTimeAsync(5_000);
  return {
    repository,
    service,
    agents,
    sshd,
    features,
    settle,
    stateOf: (id: string) =>
      service.list().find((host) => host.id === id)?.state,
  };
};

beforeEach(() => {
  Logger.overrideLogger(false);
  vi.useFakeTimers();
  setWorkflowKeyring(KEYRING);
});

afterEach(async () => {
  for (const { service, db } of opened.splice(0)) {
    await service.onModuleDestroy();
    await db.destroy();
  }
  vi.useRealTimers();
  setWorkflowKeyring(null);
});

describe('SSH hosts', () => {
  it('puts from= in the suggested line only when the request gives addresses', async () => {
    const { service } = await setup();
    const { id, publicKey } = await create(service, hostInput);

    await expect(service.getPublicKey(id)).resolves.toMatchObject({
      publicKey,
      authorizedKey: expect.not.stringContaining('from='),
    });
    const { authorizedKey } = await service.getPublicKey(id, [
      '192.0.2.10',
      '198.51.100.0/24',
    ]);
    expect(authorizedKey).toBe(
      `restrict,port-forwarding,from="192.0.2.10,198.51.100.0/24",command="virt-ssh-helper qemu:///system" ${publicKey} rebroid-KVM-1`,
    );
  });

  it('stops returning the key once the host has connected with it, and reports the host as authorized', async () => {
    const { service, sshd, settle, stateOf } = await setup();
    const created = await create(service, {
      ...hostInput,
      hostKeyFingerprint: FIRST_KEY,
    });
    expect(created.ssh?.keyAuthorized).toBe(false);
    await expect(service.getPublicKey(created.id)).resolves.toMatchObject({
      publicKey: created.publicKey,
    });

    sshd.authorized.add(created.publicKey);
    await settle();
    expect(stateOf(created.id)?.state).toBe('connected');

    await expect(service.getPublicKey(created.id)).rejects.toMatchObject({
      kind: 'InvalidState',
    });
    expect(
      service.list().find((host) => host.id === created.id)?.ssh?.keyAuthorized,
    ).toBe(true);
    await expect(service.rekey(created.id)).resolves.toMatchObject({
      pending: true,
    });
  });

  it('updates, disables and removes a host, and refuses the local host and unknown ids', async () => {
    const { service, repository, stateOf } = await setup();
    const { id } = await create(service, hostInput);
    await service.update(id, { enabled: false });
    expect(stateOf(id)).toEqual({ state: 'disabled' });

    const updated = await service.update(id, { name: 'Renamed', port: 2200 });
    expect(updated).toMatchObject({
      name: 'Renamed',
      ssh: { port: 2200, address: 'kvm1.example.com' },
    });

    await repository.syncLocalHost(true);
    await expect(service.update('local', { name: 'x' })).rejects.toMatchObject({
      kind: 'Unsupported',
    });
    await expect(service.remove('nope')).rejects.toMatchObject({
      kind: 'NotFound',
    });

    await service.remove(id);
    expect(service.list()).toEqual([]);
    await expect(service.getPublicKey(id)).rejects.toBeInstanceOf(
      LibvirtAdapterError,
    );
  });

  it('connects on request once the key is authorized, without waiting for the retry', async () => {
    const { service, repository, sshd, stateOf } = await setup();
    const created = await create(service, {
      ...hostInput,
      hostKeyFingerprint: FIRST_KEY,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(stateOf(created.id)).toMatchObject({
      state: 'unreachable',
      reason: { code: 'authentication-failed' },
    });
    // A re-keyed key the host rejected is skipped for 30 s; a request tries it again.
    const rekeyed = await service.rekey(created.id);
    await vi.advanceTimersByTimeAsync(0);
    sshd.authorized.add(rekeyed.publicKey);

    const attempts = sshd.attempts.length;
    const host = await service.reconnect(created.id);
    expect(host.state.state).toBe('connected');
    expect(sshd.attempts.length).toBeGreaterThan(attempts);
    expect((await repository.findById(created.id))?.publicKey).toBe(
      rekeyed.publicKey,
    );

    await expect(service.reconnect('nope')).rejects.toMatchObject({
      kind: 'NotFound',
    });
    await repository.syncLocalHost(true);
    await expect(service.reconnect('local')).rejects.toMatchObject({
      kind: 'Unsupported',
    });
  });

  it('never exposes or stores the private key in the clear', async () => {
    const { service, repository, sshd, settle } = await setup();
    const logged: string[] = [];
    Logger.overrideLogger(['log', 'warn', 'error', 'debug', 'verbose']);
    for (const level of ['log', 'warn', 'error', 'debug', 'verbose'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation(
        (...args: unknown[]) => {
          logged.push(args.map(String).join(' '));
        },
      );
    }

    const created = await create(service, hostInput);
    sshd.failure = new Error('boom');
    await settle();
    const stored = await repository.findById(created.id);
    // Opened only to compare: the test reaches in through the vault.
    const rawKey = new HostPrivateKeys().open(
      created.id,
      stored?.sealedPrivateKey ?? '',
    );
    const body = rawKey?.split('\n')[1];
    expect(body).toBeTruthy();

    const everything = JSON.stringify([
      created,
      service.list(),
      await service.rekey(created.id),
      logged,
    ]);
    expect(everything).not.toContain('PRIVATE KEY');
    expect(everything).not.toContain(body);
    expect(JSON.stringify(stored)).not.toContain(body);
    expect(stored?.sealedPrivateKey).not.toContain('PRIVATE KEY');
    vi.restoreAllMocks();
  });

  it('shows host-key-changed on a mismatch, with the presented key, until the admin accepts it', async () => {
    const { service, sshd, settle, stateOf } = await setup();
    const created = await create(service, hostInput);
    sshd.authorized.add(created.publicKey);
    await settle();
    expect(stateOf(created.id)?.state).toBe('connected');

    sshd.hostKey = SECOND_KEY;
    sshd.drop();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(stateOf(created.id)).toMatchObject({
      state: 'host-key-changed',
      reason: { code: 'host-key-changed' },
    });
    expect(service.list()[0].ssh).toMatchObject({
      pinnedFingerprint: FIRST_KEY,
      presentedFingerprint: SECOND_KEY,
    });

    await service.acceptHostKey(created.id, SECOND_KEY);
    await settle();
    expect(stateOf(created.id)?.state).toBe('connected');
    expect(service.list()[0].ssh).toMatchObject({
      pinnedFingerprint: SECOND_KEY,
      presentedFingerprint: null,
    });
  });
});
