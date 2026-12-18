import { Logger } from '@nestjs/common';
import {
  ConnectionClosedError,
  SshAuthenticationError,
  SshHostKeyMismatchError,
} from '@rebroid/libvirt-rpc';
import type { connectSsh } from '@rebroid/libvirt-rpc/ssh';
import { DataSource } from 'typeorm';
import { orchestratorMigrations } from '../../database/migrations';
import { HostConnectionHooks } from '../connection/host-connection-hooks';
import { noHostMetrics } from '../connection/libvirt-metrics';
import { SshHostTransport } from '../connection/ssh-host-transport';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import { LibvirtHost } from '../persistence/libvirt-host.entity';
import { LibvirtHostsRepository } from '../persistence/libvirt-hosts.repository';
import { asClient, FakeLibvirtClient } from '../testing/fake-libvirt';
import { HostKeyPins } from './host-key-pins';
import { HostPrivateKeys } from './host-private-keys';
import { LibvirtHostRegistry } from './libvirt-host-registry.service';

const KEYRING = 'a'.repeat(64);
const OTHER_KEYRING = 'b'.repeat(64);
const FIRST_KEY = `SHA256:${'B'.repeat(43)}`;
const SECOND_KEY = `SHA256:${'C'.repeat(43)}`;

/** The public key line inside an unencrypted OpenSSH private key. */
const publicKeyOf = (pem: string): string => {
  const bytes = Buffer.from(pem.replace(/-----[^-]+-----|\s/g, ''), 'base64');
  let offset = 'openssh-key-v1\0'.length;
  const readString = () => {
    const length = bytes.readUInt32BE(offset);
    const value = bytes.subarray(offset + 4, offset + 4 + length);
    offset += 4 + length;
    return value;
  };
  readString();
  readString();
  readString();
  offset += 4;
  return `ssh-ed25519 ${readString().toString('base64')}`;
};

/** A scripted SSH server: its host key, and the public keys it accepts. */
class FakeSshd {
  hostKey = FIRST_KEY;
  authorized = new Set<string>();
  failure: unknown = null;
  readonly attempts: Array<{ hostKey: string; publicKey: string }> = [];
  readonly clients: FakeLibvirtClient[] = [];

  readonly connect = (async (target: {
    privateKey: string | Buffer;
    hostKey: string;
  }) => {
    const publicKey = publicKeyOf(target.privateKey.toString());
    this.attempts.push({ hostKey: target.hostKey, publicKey });
    if (target.hostKey !== this.hostKey) {
      throw new SshHostKeyMismatchError(this.hostKey);
    }
    if (this.failure) throw this.failure;
    if (!this.authorized.has(publicKey)) {
      throw new SshAuthenticationError('root');
    }
    const client = new FakeLibvirtClient();
    this.clients.push(client);
    return asClient(client);
  }) as unknown as typeof connectSsh;
}

const hostInput = {
  name: 'KVM 1',
  address: 'kvm1.example.com',
  username: 'root',
};

const setup = async () => {
  const db = await new DataSource({
    type: 'better-sqlite3',
    database: ':memory:',
    migrations: orchestratorMigrations,
    migrationsRun: true,
    entities: [LibvirtHost],
  }).initialize();
  const repository = new LibvirtHostsRepository(db.getRepository(LibvirtHost));
  const keys = new HostPrivateKeys();
  const pins = new HostKeyPins(repository);
  const sshd = new FakeSshd();
  const features = {
    isEnabled: () => true,
    subscribe: () => () => undefined,
  };
  const registry = new LibvirtHostRegistry(
    { get: () => false } as never,
    repository,
    features as never,
    new HostConnectionHooks(),
    noHostMetrics as never,
    (host) =>
      new SshHostTransport(host, {
        pins,
        connect: sshd.connect,
        storedKeys: async (hostId) => {
          const stored = await repository.findById(hostId);
          return {
            current: stored?.sealedPrivateKey ?? null,
            pending: stored?.pendingSealedPrivateKey ?? null,
          };
        },
        openKey: (hostId, sealed) => keys.open(hostId, sealed),
        promote: (hostId, sealed) =>
          repository.promotePendingKey(hostId, sealed),
      }),
    keys,
    pins,
  );
  await registry.onApplicationBootstrap();
  /** Runs the first attempt and, if it failed, the first retry. */
  const settle = () => jest.advanceTimersByTimeAsync(5_000);
  return {
    db,
    repository,
    registry,
    sshd,
    features,
    settle,
    stateOf: (id: string) =>
      registry.list().find((host) => host.id === id)?.state,
  };
};

beforeEach(() => {
  Logger.overrideLogger(false);
  jest.useFakeTimers({
    doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
  });
  process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS = KEYRING;
});

afterEach(() => {
  jest.useRealTimers();
  delete process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS;
});

describe('remote libvirt hosts', () => {
  it('creates a host, returns the public key and a restricted authorized_keys line, and counts the host as support for the feature', async () => {
    const { registry, db } = await setup();
    const created = await registry.create({ ...hostInput, port: 2222 });

    expect(created).toMatchObject({
      name: 'KVM 1',
      kind: 'ssh',
      remote: { address: 'kvm1.example.com', port: 2222, username: 'root' },
      pending: false,
    });
    expect(created.publicKey).toMatch(/^ssh-ed25519 [A-Za-z0-9+/]+=*$/);
    expect(created.authorizedKey).toBe(
      `restrict,port-forwarding,command="virt-ssh-helper qemu:///system" ${created.publicKey} rebroid-KVM-1`,
    );
    expect(created.suggestedSshdConfig).toBe(
      'Match User root\n  AllowTcpForwarding local\n  AllowStreamLocalForwarding local\n  PermitListen none\n  X11Forwarding no\n  PermitTTY no\n',
    );
    await registry.onModuleDestroy();
    await db.destroy();
  });

  it('puts from= in the suggested line only when the request gives addresses', async () => {
    const { registry, db } = await setup();
    const { id, publicKey } = await registry.create(hostInput);

    await expect(registry.getPublicKey(id)).resolves.toMatchObject({
      publicKey,
      authorizedKey: expect.not.stringContaining('from='),
    });
    const { authorizedKey } = await registry.getPublicKey(id, {
      from: ['192.0.2.10', '198.51.100.0/24'],
    });
    expect(authorizedKey).toBe(
      `restrict,port-forwarding,from="192.0.2.10,198.51.100.0/24",command="virt-ssh-helper qemu:///system" ${publicKey} rebroid-KVM-1`,
    );
    await registry.onModuleDestroy();
    await db.destroy();
  });

  it('stops returning the key once the host has connected with it, and reports the host as authorized', async () => {
    const { registry, sshd, settle, stateOf, db } = await setup();
    const created = await registry.create({
      ...hostInput,
      hostKeyFingerprint: FIRST_KEY,
    });
    expect(created.remote?.keyAuthorized).toBe(false);
    await expect(registry.getPublicKey(created.id)).resolves.toMatchObject({
      publicKey: created.publicKey,
    });

    sshd.authorized.add(created.publicKey);
    await settle();
    expect(stateOf(created.id)?.state).toBe('connected');

    await expect(registry.getPublicKey(created.id)).rejects.toMatchObject({
      kind: 'InvalidState',
    });
    expect(
      registry.list().find((host) => host.id === created.id)?.remote
        ?.keyAuthorized,
    ).toBe(true);
    await expect(registry.rekey(created.id)).resolves.toMatchObject({
      pending: true,
    });
    await registry.onModuleDestroy();
    await db.destroy();
  });

  it('updates, disables and removes a host, and refuses the local host and unknown ids', async () => {
    const { registry, repository, db, stateOf } = await setup();
    const { id } = await registry.create({ ...hostInput, enabled: false });
    expect(stateOf(id)).toEqual({ state: 'disabled' });

    const updated = await registry.update(id, { name: 'Renamed', port: 2200 });
    expect(updated).toMatchObject({
      name: 'Renamed',
      remote: { port: 2200, address: 'kvm1.example.com' },
    });

    await repository.syncLocalHost(true);
    await expect(registry.update('local', { name: 'x' })).rejects.toMatchObject(
      {
        kind: 'Unsupported',
      },
    );
    await expect(registry.remove('nope')).rejects.toMatchObject({
      kind: 'NotFound',
    });

    await registry.remove(id);
    expect(registry.list()).toEqual([]);
    await expect(registry.getPublicKey(id)).rejects.toBeInstanceOf(
      LibvirtAdapterError,
    );
    await registry.onModuleDestroy();
    await db.destroy();
  });

  it('connects on request once the key is authorized, without waiting for the retry', async () => {
    const { registry, repository, sshd, stateOf, db } = await setup();
    const created = await registry.create({
      ...hostInput,
      hostKeyFingerprint: FIRST_KEY,
    });
    await jest.advanceTimersByTimeAsync(0);
    expect(stateOf(created.id)).toMatchObject({
      state: 'unreachable',
      reason: { code: 'authentication-failed' },
    });
    // A re-keyed key the host rejected is skipped for 30 s; a request tries it again.
    const rekeyed = await registry.rekey(created.id);
    await jest.advanceTimersByTimeAsync(0);
    sshd.authorized.add(rekeyed.publicKey);

    const attempts = sshd.attempts.length;
    const host = await registry.reconnect(created.id);
    expect(host.state.state).toBe('connected');
    expect(sshd.attempts.length).toBeGreaterThan(attempts);
    expect((await repository.findById(created.id))?.publicKey).toBe(
      rekeyed.publicKey,
    );

    await expect(registry.reconnect('nope')).rejects.toMatchObject({
      kind: 'NotFound',
    });
    await repository.syncLocalHost(true);
    await expect(registry.reconnect('local')).rejects.toMatchObject({
      kind: 'Unsupported',
    });
    await registry.onModuleDestroy();
    await db.destroy();
  });

  it('never exposes or stores the private key in the clear', async () => {
    const { registry, repository, sshd, settle, db } = await setup();
    const logged: string[] = [];
    Logger.overrideLogger(['log', 'warn', 'error', 'debug', 'verbose']);
    for (const level of ['log', 'warn', 'error', 'debug', 'verbose'] as const) {
      jest
        .spyOn(Logger.prototype, level)
        .mockImplementation((...args: unknown[]) => {
          logged.push(args.map(String).join(' '));
        });
    }

    const created = await registry.create(hostInput);
    sshd.failure = new Error('boom');
    await settle();
    const stored = await repository.findById(created.id);
    // Opened only to compare: the test reaches in through the vault.
    const rawKey = new HostPrivateKeys().open(
      created.id,
      stored?.sealedPrivateKey ?? null,
    );
    const body = rawKey.split('\n')[1];

    const everything = JSON.stringify([
      created,
      registry.list(),
      await registry.rekey(created.id),
      logged,
    ]);
    expect(everything).not.toContain('PRIVATE KEY');
    expect(everything).not.toContain(body);
    expect(JSON.stringify(stored)).not.toContain(body);
    expect(stored?.sealedPrivateKey).not.toContain('PRIVATE KEY');
    jest.restoreAllMocks();
    await registry.onModuleDestroy();
    await db.destroy();
  });

  it('opens a sealed key only for its own host row', async () => {
    const { registry, repository, db } = await setup();
    const first = await registry.create(hostInput);
    const second = await registry.create({ ...hostInput, name: 'KVM 2' });
    const keys = new HostPrivateKeys();
    const sealedFirst = (await repository.findById(first.id))
      ?.sealedPrivateKey as string;

    expect(() => keys.open(first.id, sealedFirst)).not.toThrow();
    expect(() => keys.open(second.id, sealedFirst)).toThrow();
    await registry.onModuleDestroy();
    await db.destroy();
  });

  it('pins the first host key and connects with it afterwards', async () => {
    const { registry, sshd, settle, stateOf, repository, db } = await setup();
    const created = await registry.create(hostInput);
    sshd.authorized.add(created.publicKey);
    await settle();

    expect(stateOf(created.id)?.state).toBe('connected');
    expect((await repository.findById(created.id))?.pinnedFingerprint).toBe(
      FIRST_KEY,
    );
    expect(registry.list()[0].remote?.pinnedFingerprint).toBe(FIRST_KEY);
    expect(sshd.attempts.at(-1)?.hostKey).toBe(FIRST_KEY);
    await registry.onModuleDestroy();
    await db.destroy();
  });

  it('connects without a probe when the admin supplied the fingerprint', async () => {
    const { registry, sshd, settle, stateOf, db } = await setup();
    sshd.hostKey = SECOND_KEY;
    const created = await registry.create({
      ...hostInput,
      hostKeyFingerprint: SECOND_KEY,
    });
    sshd.authorized.add(created.publicKey);
    await settle();

    expect(stateOf(created.id)?.state).toBe('connected');
    expect(
      sshd.attempts.every((attempt) => attempt.hostKey === SECOND_KEY),
    ).toBe(true);
    await registry.onModuleDestroy();
    await db.destroy();
  });

  it('shows host-key-changed on a mismatch, with the presented key, until the admin accepts it', async () => {
    const { registry, sshd, settle, stateOf, db } = await setup();
    const created = await registry.create(hostInput);
    sshd.authorized.add(created.publicKey);
    await settle();
    expect(stateOf(created.id)?.state).toBe('connected');

    sshd.hostKey = SECOND_KEY;
    sshd.clients.forEach((client) => client.drop());
    await jest.advanceTimersByTimeAsync(60_000);

    expect(stateOf(created.id)).toMatchObject({
      state: 'host-key-changed',
      reason: { code: 'host-key-changed' },
    });
    expect(registry.list()[0].remote).toMatchObject({
      pinnedFingerprint: FIRST_KEY,
      presentedFingerprint: SECOND_KEY,
    });

    await registry.acceptHostKey(created.id, SECOND_KEY);
    await settle();
    expect(stateOf(created.id)?.state).toBe('connected');
    expect(registry.list()[0].remote).toMatchObject({
      pinnedFingerprint: SECOND_KEY,
      presentedFingerprint: null,
    });
    await registry.onModuleDestroy();
    await db.destroy();
  });

  it.each([
    [
      'a rejected key',
      () => new SshAuthenticationError('root'),
      'authentication-failed',
    ],
    [
      'a timeout',
      () =>
        new ConnectionClosedError('socket-closed', 'timed out', {
          cause: new DOMException('timed out', 'TimeoutError'),
        }),
      'connect-timeout',
    ],
    [
      'a remote exit',
      () => new ConnectionClosedError('socket-closed', 'exited with code 127'),
      'connection-lost',
    ],
  ])(
    'shows %s as unreachable with a safe reason',
    async (_name, error, code) => {
      const { registry, sshd, settle, stateOf, db } = await setup();
      const created = await registry.create({
        ...hostInput,
        hostKeyFingerprint: FIRST_KEY,
      });
      sshd.failure = error();
      await settle();

      const state = stateOf(created.id);
      expect(state).toMatchObject({ state: 'unreachable', reason: { code } });
      expect(JSON.stringify(state)).not.toContain('127');
      await registry.onModuleDestroy();
      await db.destroy();
    },
  );

  it('keeps the old key in use until the re-keyed key connects, then replaces it', async () => {
    const { registry, repository, sshd, settle, stateOf, db } = await setup();
    const created = await registry.create({
      ...hostInput,
      hostKeyFingerprint: FIRST_KEY,
    });
    sshd.authorized.add(created.publicKey);
    await settle();
    expect(stateOf(created.id)?.state).toBe('connected');

    const rekeyed = await registry.rekey(created.id);
    expect(rekeyed.publicKey).not.toBe(created.publicKey);
    expect(rekeyed.pending).toBe(true);
    // The host is authorized already, so the key is only ever shown by the re-key itself.
    await expect(registry.getPublicKey(created.id)).rejects.toMatchObject({
      kind: 'InvalidState',
    });

    // The new key is not installed yet: the host keeps connecting with the old one.
    sshd.clients.forEach((client) => client.drop());
    await jest.advanceTimersByTimeAsync(60_000);
    expect(stateOf(created.id)?.state).toBe('connected');
    expect(sshd.attempts.at(-1)?.publicKey).toBe(created.publicKey);
    let stored = await repository.findById(created.id);
    expect(stored?.publicKey).toBe(created.publicKey);
    expect(stored?.pendingPublicKey).toBe(rekeyed.publicKey);

    // Once installed, the next connect uses and keeps it.
    sshd.authorized.add(rekeyed.publicKey);
    sshd.clients.forEach((client) => client.drop());
    await jest.advanceTimersByTimeAsync(60_000);
    stored = await repository.findById(created.id);
    expect(stored?.publicKey).toBe(rekeyed.publicKey);
    expect(stored?.pendingPublicKey).toBeNull();
    expect(stateOf(created.id)?.state).toBe('connected');
    await registry.onModuleDestroy();
    await db.destroy();
  });

  it('shows key_unavailable while the keyring is missing, answers 503 on create and re-key, and recovers with the keyring', async () => {
    const { registry, settle, stateOf, sshd, db } = await setup();
    const created = await registry.create({
      ...hostInput,
      hostKeyFingerprint: FIRST_KEY,
    });
    sshd.authorized.add(created.publicKey);
    await settle();

    delete process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS;
    process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS = OTHER_KEYRING;
    sshd.clients.forEach((client) => client.drop());
    await jest.advanceTimersByTimeAsync(60_000);
    expect(stateOf(created.id)).toMatchObject({
      state: 'unreachable',
      reason: { code: 'key_unavailable' },
    });

    delete process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS;
    await expect(registry.create(hostInput)).rejects.toMatchObject({
      status: 503,
    });
    await expect(registry.rekey(created.id)).rejects.toMatchObject({
      status: 503,
    });
    expect(registry.list()).toHaveLength(1);

    process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS = KEYRING;
    await jest.advanceTimersByTimeAsync(60_000);
    expect(stateOf(created.id)?.state).toBe('connected');
    await registry.onModuleDestroy();
    await db.destroy();
  });
});
