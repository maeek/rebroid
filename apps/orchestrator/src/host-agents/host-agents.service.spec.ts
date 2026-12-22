import { ServiceUnavailableException } from '@nestjs/common';
import {
  type AgentIdentity,
  type AgentService,
  type AgentStatus,
  enrolAgent,
  runAgent,
} from '@rebroid/agent-protocol';
import { createServer, connect, type AddressInfo } from 'node:net';
import { DataSource } from 'typeorm';
import { orchestratorMigrations } from '../database/migrations';
import { MetricsService } from '../metrics/metrics.service';
import { AgentAuthorityService } from './agent-authority.service';
import { HostAgentMetrics } from './host-agent-metrics';
import { HostAgentsService } from './host-agents.service';
import { AgentAuthority } from './persistence/agent-authority.entity';
import { HostAgent } from './persistence/host-agent.entity';
import { HostAgentsRepository } from './persistence/host-agents.repository';

const freePort = async (): Promise<number> => {
  const server = createServer();
  await new Promise<void>((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve()),
  );
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
};

const isOpen = (port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = connect(port, '127.0.0.1');
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });

const until = async (holds: () => boolean | Promise<boolean>) => {
  const deadline = Date.now() + 10_000;
  while (!(await holds())) {
    if (Date.now() > deadline) throw new Error('Timed out waiting.');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

const silent = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

const idle: AgentService = {
  operations: {},
  encodeError: () => ({ type: 'none', message: '' }),
};

describe('HostAgentsService', () => {
  jest.setTimeout(20_000);

  const saved = { ...process.env };
  let db: DataSource;
  let port: number;
  let service: HostAgentsService;
  let agents: ReturnType<typeof runAgent>[];

  /** What a new process of the orchestrator starts with. */
  const boot = async () => {
    const repository = new HostAgentsRepository(db.getRepository(HostAgent));
    const settings: Record<string, unknown> = {
      'app.hostAgents.bindHost': '127.0.0.1',
      'app.hostAgents.port': port,
      'app.hostAgents.publicPort': port,
    };
    service = new HostAgentsService(
      { getOrThrow: (key: string) => settings[key] } as never,
      new AgentAuthorityService(repository),
      repository,
      new HostAgentMetrics(new MetricsService()),
    );
    await service.onModuleInit();
  };

  const accept = (hostId: string) => {
    const seen: AgentStatus['status'][] = [];
    const release = service.accept(hostId, ({ status }) => {
      seen.push(status);
    });
    return { seen, release };
  };

  const enrol = (token: string) =>
    enrolAgent(token, AbortSignal.timeout(5_000));

  const run = (identity: AgentIdentity) => {
    const agent = runAgent({
      identity,
      version: 'v1.2.3',
      service: idle,
      log: silent,
    });
    agents.push(agent);
    return agent;
  };

  const addHost = (id: string) =>
    db.query(
      `INSERT INTO libvirt_hosts (id, kind, name) VALUES ('${id}', 'agent', '${id}')`,
    );
  const removeHost = async (id: string) => {
    await db.query(`DELETE FROM libvirt_hosts WHERE id = '${id}'`);
    await service.hostRemoved(id);
  };

  beforeEach(async () => {
    process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS = 'a'.repeat(64);
    agents = [];
    db = await new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: [AgentAuthority, HostAgent],
      migrations: orchestratorMigrations,
      migrationsRun: true,
    }).initialize();
    await addHost('far');
    port = await freePort();
    await boot();
  });

  afterEach(async () => {
    await service.onModuleDestroy();
    await Promise.all(agents.map((agent) => agent.stop(0)));
    await db.destroy();
    process.env = { ...saved };
  });

  it('listens from the first token until the last agent host is removed', async () => {
    const { seen } = accept('far');
    expect(seen).toEqual(['not-enrolled']);
    expect(await isOpen(port)).toBe(false);

    await service.issueToken('far', '127.0.0.1');
    await until(() => isOpen(port));

    await removeHost('far');
    expect(await isOpen(port)).toBe(false);
    expect(await db.query('SELECT * FROM agent_authority')).toEqual([]);
  });

  it('lets the agent in that used the token, also after a restart', async () => {
    accept('far');
    const { token } = await service.issueToken('far', '127.0.0.1');
    await until(() => isOpen(port));

    const identity = await enrol(token);
    const agent = run(identity);
    await until(() => service.connectedAgent('far') !== null);
    expect(service.connectedAgent('far')).toEqual({
      version: 'v1.2.3',
      address: '127.0.0.1',
      duplicate: null,
    });

    await agent.stop(0);
    await service.onModuleDestroy();
    await boot();
    accept('far');
    run(identity);
    await until(() => service.connectedAgent('far') !== null);
  });

  it('hands a linked agent to who accepts the host next', async () => {
    const first = accept('far');
    const { token } = await service.issueToken('far', '127.0.0.1');
    await until(() => isOpen(port));
    run(await enrol(token));
    await until(() => service.connectedAgent('far') !== null);

    const second = accept('far');
    expect(second.seen).toEqual(['connected']);
    first.release();
    expect(service.connectedAgent('far')).not.toBeNull();

    second.release();
    expect(service.connectedAgent('far')).toBeNull();
    expect(second.seen).toEqual(['connected']);
  });

  it('gives an address without a port the published one', async () => {
    const { token } = await service.issueToken('far', '[2001:db8::1]');
    const other = await service.issueToken('far', 'rebroid.example.com:8444');

    const addressOf = (text: string) =>
      (
        JSON.parse(
          Buffer.from(text.slice('rbh1_'.length), 'base64url').toString(),
        ) as { a: string }
      ).a;
    expect(addressOf(token)).toBe(`[2001:db8::1]:${port}`);
    expect(addressOf(other.token)).toBe('rebroid.example.com:8444');
  });

  it('starts when its port is in use, and listens once it is free', async () => {
    await service.issueToken('far', '127.0.0.1');
    await service.onModuleDestroy();
    const other = createServer();
    await new Promise<void>((resolve) =>
      other.listen(port, '127.0.0.1', () => resolve()),
    );

    await boot();
    const { seen } = accept('far');
    await until(() => seen.includes('link-unavailable'));

    await new Promise((resolve) => other.close(resolve));
    await until(() => seen.at(-1) !== 'link-unavailable');
    expect(await isOpen(port)).toBe(true);
  });

  it('answers 503 for a token without a keyring and changes nothing', async () => {
    delete process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS;
    delete process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE;

    await expect(service.issueToken('far', '127.0.0.1')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );

    expect(await db.query('SELECT * FROM agent_authority')).toEqual([]);
    expect(await db.query('SELECT * FROM host_agents')).toEqual([]);
  });

  it('keeps the agents when the keyring is back before the next token', async () => {
    await addHost('near');
    const { token } = await service.issueToken('far', '127.0.0.1');
    accept('far');
    run(await enrol(token));
    await until(() => service.connectedAgent('far') !== null);
    await service.onModuleDestroy();
    const authority = await db.query('SELECT * FROM agent_authority');

    delete process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS;
    await boot();
    expect(accept('far').seen).toEqual(['link-unavailable']);

    process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS = 'a'.repeat(64);
    await service.issueToken('near', '127.0.0.1');
    expect(await db.query('SELECT * FROM agent_authority')).toEqual(authority);
    await until(() => service.connectedAgent('far') !== null);
  });

  it('says that a command is open until its agent has the host', async () => {
    let problem: 'other-host' | null = 'other-host';
    service.accept(
      'far',
      () => undefined,
      () => Promise.resolve(problem),
    );
    expect(service.openEnrolment('far')).toBeNull();
    const { token } = await service.issueToken('far', '127.0.0.1');
    expect(service.openEnrolment('far')).toEqual({ refusal: null });

    const identity = await enrol(token);
    const refused = run(identity);
    await until(() => service.openEnrolment('far')?.refusal != null);
    expect(service.openEnrolment('far')).toMatchObject({
      refusal: { reason: 'other-host', address: '127.0.0.1' },
    });
    await refused.stop(0);
    await service.onModuleDestroy();
    await boot();
    expect(service.openEnrolment('far')).toEqual({ refusal: null });

    problem = null;
    accept('far');
    run(identity);
    await until(() => service.connectedAgent('far') !== null);
    expect(service.openEnrolment('far')).toBeNull();

    await service.issueToken('far', '127.0.0.1');
    await removeHost('far');
    expect(service.openEnrolment('far')).toBeNull();
  });

  it('replaces an authority the keyring cannot open with the next token', async () => {
    await addHost('near');
    await service.issueToken('near', '127.0.0.1');
    accept('far');
    const old = await service.issueToken('far', '127.0.0.1');
    await until(() => isOpen(port));
    run(await enrol(old.token));
    await until(() => service.connectedAgent('far') !== null);
    await service.onModuleDestroy();
    const hosts = await db.query('SELECT id FROM libvirt_hosts ORDER BY id');

    process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS = 'b'.repeat(64);
    await boot();
    const far = accept('far');
    const near = accept('near');
    expect(far.seen).toEqual(['link-unavailable']);
    expect(await isOpen(port)).toBe(false);

    const { token } = await service.issueToken('far', '127.0.0.1');
    await until(() => near.seen.at(-1) === 'not-enrolled');
    expect(await db.query('SELECT hostId, keyHash FROM host_agents')).toEqual([
      { hostId: 'far', keyHash: null },
    ]);
    expect(await db.query('SELECT id FROM libvirt_hosts ORDER BY id')).toEqual(
      hosts,
    );

    run(await enrol(token));
    await until(() => service.connectedAgent('far') !== null);
  });
});
