import { Logger } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { enrolAgent, runAgent } from '@rebroid/agent-protocol';
import {
  createRemoteLibvirt,
  libvirtAgentService,
} from '@rebroid/libvirt-adapter';
import { createSshLibvirt } from '@rebroid/libvirt-adapter/ssh';
import {
  FakeSshd,
  freshHostSeed,
  InMemoryLibvirt,
  until,
} from '@rebroid/libvirt-adapter/testing';
import { DataSource } from 'typeorm';
import { orchestratorMigrations } from '../database/migrations';
import {
  HOST_AGENTS,
  type HostAgentsPort,
} from '../host-agents/contracts/host-agents.port';
import { HostAgentsModule } from '../host-agents/host-agents.module';
import { serveHostAgents } from '../host-agents/testing/serve-host-agents';
import { HostKeyPins } from './hosts/host-key-pins';
import { HostPrivateKeys } from './hosts/host-private-keys';
import { LibvirtHostsService } from './hosts/libvirt-hosts.service';
import { sshAddressOf, sshHostKeys } from './hosts/ssh-host-keys';
import { LibvirtHost } from './persistence/libvirt-host.entity';
import { LibvirtHostsRepository } from './persistence/libvirt-hosts.repository';
import { setWorkflowKeyring } from '../database/workflow-keyring';

const HOST_KEY = `SHA256:${'B'.repeat(43)}`;
const silent = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

/** An SSH host that gets an agent, over the real link on 127.0.0.1. */
describe('from SSH to an agent', () => {
  jest.setTimeout(70_000);

  const saved = { ...process.env };
  const metrics = { hostState: jest.fn(), forget: jest.fn() };
  let module: TestingModule;
  let db: DataSource;
  let sshd: FakeSshd;
  let service: LibvirtHostsService;
  let running: ReturnType<typeof runAgent>[];
  let rebroid: Awaited<ReturnType<typeof serveHostAgents>>;

  beforeEach(async () => {
    Logger.overrideLogger(false);
    setWorkflowKeyring('a'.repeat(64));
    running = [];
    module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () => ({
              app: {
                hostAgents: {
                  image: 'registry.example/host-agent:v1.2.3',
                },
              },
            }),
          ],
        }),
        TypeOrmModule.forRoot({
          type: 'better-sqlite3',
          database: ':memory:',
          autoLoadEntities: true,
          migrations: orchestratorMigrations,
          migrationsRun: true,
        }),
        TypeOrmModule.forFeature([LibvirtHost]),
        HostAgentsModule,
      ],
    }).compile();
    await module.init();
    db = module.get(DataSource);
    const agents = module.get<HostAgentsPort>(HOST_AGENTS);
    rebroid = await serveHostAgents(agents);
    const repository = new LibvirtHostsRepository(
      db.getRepository(LibvirtHost),
    );
    const privateKeys = new HostPrivateKeys();
    const pins = new HostKeyPins(repository);
    sshd = new FakeSshd(HOST_KEY);
    service = new LibvirtHostsService(
      module.get(ConfigService),
      repository,
      { isEnabled: () => true, subscribe: () => () => undefined } as never,
      metrics as never,
      agents,
      (record) =>
        record.kind === 'agent'
          ? createRemoteLibvirt({ hostId: record.id, agents })
          : createSshLibvirt({
              hostId: record.id,
              address: sshAddressOf(record),
              keys: sshHostKeys(record, { repository, pins, privateKeys }),
              openers: sshd.openers,
            }),
      privateKeys,
      pins,
    );
    await service.onApplicationBootstrap();
  });

  afterEach(async () => {
    await service.onModuleDestroy();
    await Promise.all(running.map((agent) => agent.stop(0)));
    await module.close();
    await rebroid.close();
    process.env = { ...saved };
  });

  const host = (id: string) => service.list().find((each) => each.id === id);
  const openSsh = () => sshd.clients.filter(({ isClosed }) => !isClosed);
  const read = async (table: string) => db.query(`SELECT * FROM ${table}`);

  const connectedSshHost = async () => {
    const { host: added, publicKey } = await service.createSshHost({
      name: 'KVM',
      address: 'kvm.example.com',
      username: 'root',
      hostKeyFingerprint: HOST_KEY,
    });
    sshd.authorized.add(publicKey.publicKey);
    await service.reconnect(added.id);
    await until(
      'the key to be marked',
      () => host(added.id)?.ssh?.keyAuthorized === true,
    );
    return added.id;
  };

  const tokenOf = (command: string) =>
    /REBROID_AGENT_TOKEN=(\S+)/.exec(command)?.[1] ?? '';

  /** The agent of a machine, as its container runs it. */
  const startAgent = async (
    id: string,
    token: string,
    libvirt: { hostname: string } | 'away' = { hostname: 'kvm-host' },
  ) => {
    const seed = freshHostSeed(id);
    const daemon = new InMemoryLibvirt([{ id, seed }]);
    const since = new Date();
    daemon.setHostState(
      id,
      libvirt === 'away'
        ? { state: 'unreachable', since }
        : {
            state: 'connected',
            since,
            info: {
              ...libvirt,
              libvirtVersion: '12.10.0',
              qemuVersion: '9.2.0',
              kvm: true,
            },
          },
    );
    const identity = await enrolAgent(token, AbortSignal.timeout(5_000));
    running.push(
      runAgent({
        identity,
        version: 'v1.2.3',
        services: [libvirtAgentService(daemon.hostView(id))],
        log: silent,
      }),
    );
    return { seed, daemon };
  };

  it('keeps the host on SSH, with all it has, until the command is used', async () => {
    const id = await connectedSshHost();
    const before = await read('libvirt_hosts');

    await service.enrol(id, rebroid.address, { docker: false });
    await service.enrol(id, rebroid.address, { docker: false });

    expect(await read('libvirt_hosts')).toEqual(before);
    expect(host(id)).toMatchObject({
      kind: 'ssh',
      agent: null,
      state: { state: 'connected' },
    });
    expect(openSsh().length).toBeGreaterThan(0);
  });

  it('turns the host into an agent host with its first connection, ends SSH and keeps the id and its machines', async () => {
    const id = await connectedSshHost();
    await db.query(
      `INSERT INTO virtual_machine_metadata (hostId, uuid, ownerUserId, tags, note, lastSeenAt, checkedAt)
       VALUES (?, 'machine', 'owner', '[]', '', datetime('now'), datetime('now'))`,
      [id],
    );
    const machines = await read('virtual_machine_metadata');
    const changes: string[] = [];
    service.inventoryEvents.subscribe(({ hostId, kind }) => {
      if (hostId === id) changes.push(kind);
    });
    let everMissing = false;
    service.subscribe(() => {
      everMissing ||= host(id) === undefined;
    });

    const { command } = await service.enrol(id, rebroid.address, {
      docker: false,
    });
    const { seed } = await startAgent(id, tokenOf(command));
    await until(
      'the agent to take the host over',
      () => host(id)?.kind === 'agent' && host(id)?.state.state === 'connected',
      10_000,
    );

    expect(host(id)).toMatchObject({
      name: 'KVM',
      agent: { version: 'v1.2.3' },
      ssh: null,
    });
    expect(openSsh()).toEqual([]);
    const attempts = sshd.attempts.length;
    expect(await read('libvirt_hosts')).toEqual([
      expect.objectContaining({
        id,
        kind: 'agent',
        address: null,
        username: null,
        pinnedFingerprint: null,
        publicKey: null,
        sealedPrivateKey: null,
        keyAuthorized: 0,
      }),
    ]);
    expect(await read('virtual_machine_metadata')).toEqual(machines);
    expect(everMissing).toBe(false);
    // The host counts as connected before its machines have been read again.
    await until(
      'the machines to be read from the agent',
      () => changes.at(-1) === 'resynced',
      10_000,
    );
    expect(changes.filter((kind) => kind === 'disconnected')).toHaveLength(1);
    // Reads go to the agent now, and nothing tries SSH again.
    const networks = await service.portsOf(id).inventory.listNetworks(id);
    expect(networks).toHaveLength(seed.networks.length);
    await expect(service.reconnect(id)).rejects.toMatchObject({
      kind: 'Unsupported',
    });
    expect(sshd.attempts).toHaveLength(attempts);
  });

  const staysOnSsh = async (id: string, reason: string) => {
    const before = await read('libvirt_hosts');
    await until(
      'the agent to be refused',
      () => host(id)?.openEnrolment?.refusal?.reason === reason,
      20_000,
    );
    expect(await read('libvirt_hosts')).toEqual(before);
    expect(host(id)).toMatchObject({
      kind: 'ssh',
      state: { state: 'connected' },
    });
    expect(openSsh().length).toBeGreaterThan(0);
  };

  it('keeps the host on SSH when the command was run on another machine', async () => {
    const id = await connectedSshHost();
    const { command } = await service.enrol(id, rebroid.address, {
      docker: false,
    });
    await startAgent(id, tokenOf(command), { hostname: 'other-host' });
    await staysOnSsh(id, 'other-host');
  });

  it('keeps the host on SSH until the agent reaches libvirt', async () => {
    const id = await connectedSshHost();
    const { command } = await service.enrol(id, rebroid.address, {
      docker: false,
    });
    const { daemon } = await startAgent(id, tokenOf(command), 'away');
    await staysOnSsh(id, 'not-ready');

    daemon.setHostState(id, {
      state: 'connected',
      since: new Date(),
      info: {
        hostname: 'kvm-host',
        libvirtVersion: '12.10.0',
        qemuVersion: '9.2.0',
        kvm: true,
      },
    });
    await until(
      'the agent to take the host over',
      () => host(id)?.kind === 'agent' && host(id)?.state.state === 'connected',
      40_000,
    );
    expect(host(id)?.openEnrolment).toBeNull();
  });

  it('lets no agent of a disabled host in', async () => {
    const id = await connectedSshHost();
    const { command } = await service.enrol(id, rebroid.address, {
      docker: false,
    });
    await service.update(id, { enabled: false });
    await startAgent(id, tokenOf(command));
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(host(id)).toMatchObject({
      kind: 'ssh',
      state: { state: 'disabled' },
    });
  });
});
