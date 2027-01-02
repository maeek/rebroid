import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AGENT_PATH,
  type AgentIdentity,
  type AgentService,
  type AgentStatus,
  enrolAgent,
  readEnrolmentToken,
  runAgent,
} from '@rebroid/agent-protocol';
import { shortenDelays } from '../../../../test/shorten-timers';
import { once } from 'node:events';
import { connect } from 'node:net';
import { DataSource } from 'typeorm';
import { MetricsService } from '../metrics/metrics.service';
import { AgentAuthorityService } from './agent-authority.service';
import { HostAgentMetrics } from './host-agent-metrics';
import { HostAgentsService } from './host-agents.service';
import { AgentAuthority } from './persistence/agent-authority.entity';
import { HostAgent } from './persistence/host-agent.entity';
import { HostAgentsRepository } from './persistence/host-agents.repository';
import { serveHostAgents } from './testing/serve-host-agents';
import { setWorkflowKeyring } from '../database/workflow-keyring';
import { openTestDatabase } from '../database/testing/open-test-database';

const until = async (holds: () => boolean | Promise<boolean>) => {
  const deadline = Date.now() + 10_000;
  while (!(await holds())) {
    if (Date.now() > deadline) throw new Error('Timed out waiting.');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

/** Whether an agent's WebSocket is taken at `address`. */
const isOpen = (address: string) =>
  new Promise<boolean>((resolve) => {
    const webSocket = new WebSocket(address.replace('http', 'ws') + AGENT_PATH);
    webSocket.addEventListener('open', () => {
      webSocket.close();
      resolve(true);
    });
    webSocket.addEventListener('error', () => resolve(false));
  });

const silent = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

const idle: AgentService = {
  name: 'libvirt',
  operations: {},
  encodeError: () => ({ type: 'none', message: '' }),
};

describe('HostAgentsService', () => {
  vi.setConfig({ testTimeout: 20_000, hookTimeout: 20_000 });

  const saved = { ...process.env };
  let db: DataSource;
  let rebroid: Awaited<ReturnType<typeof serveHostAgents>>;
  let service: HostAgentsService;
  let agents: ReturnType<typeof runAgent>[];
  let areAgentsOn: boolean;

  /** What a new process of the orchestrator starts with. */
  const boot = async () => {
    const repository = new HostAgentsRepository(db.getRepository(HostAgent));
    service = new HostAgentsService(
      new AgentAuthorityService(repository),
      repository,
      new HostAgentMetrics(new MetricsService()),
      { isEnabled: () => areAgentsOn } as never,
      new ConfigService({ app: { rebroidVersion: 'v1.2.3' } }),
    );
    await service.onModuleInit();
    await rebroid?.close();
    rebroid = await serveHostAgents(service, rebroid?.port);
  };

  const accept = (hostId: string, consumer = '') => {
    const seen: AgentStatus['status'][] = [];
    const release = service.consumer(consumer).accept(hostId, ({ status }) => {
      seen.push(status);
    });
    return { seen, release };
  };

  const enrol = (token: string) =>
    enrolAgent(token, AbortSignal.timeout(5_000));

  const run = (identity: AgentIdentity, services = [idle]) => {
    const agent = runAgent({
      identity,
      version: 'v1.2.3',
      services,
      log: silent,
    });
    agents.push(agent);
    return agent;
  };

  const addHost = (id: string, kind = 'agent') =>
    db.query(
      `INSERT INTO libvirt_hosts (id, kind, name) VALUES ('${id}', '${kind}', '${id}')`,
    );
  const removeHost = async (id: string) => {
    await db.query(`DELETE FROM libvirt_hosts WHERE id = '${id}'`);
    await service.hostRemoved(id);
  };

  beforeEach(async () => {
    Logger.overrideLogger(false);
    setWorkflowKeyring('a'.repeat(64));
    agents = [];
    areAgentsOn = true;
    db = await openTestDatabase([AgentAuthority, HostAgent]);
    await addHost('far');
    await boot();
  });

  afterEach(async () => {
    await service.onModuleDestroy();
    await rebroid.close();
    await Promise.all(agents.map((agent) => agent.stop(0)));
    await db.destroy();
    process.env = { ...saved };
  });

  it('hands a linked agent to who accepts the host next', async () => {
    const first = accept('far');
    const { token } = await service.issueToken('far', rebroid.address);
    await until(() => isOpen(rebroid.address));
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

  it('tells everyone who follows a removed host that it has no agent', async () => {
    await addHost('near');
    await service.issueToken('near', rebroid.address);
    const { token } = await service.issueToken('far', rebroid.address);
    const libvirt = accept('far');
    const docker = accept('far', 'docker');
    run(await enrol(token));
    await until(() => docker.seen.at(-1) === 'connected');

    await removeHost('far');

    expect(libvirt.seen.at(-1)).toBe('not-enrolled');
    expect(docker.seen.at(-1)).toBe('not-enrolled');
    expect(service.connectedAgent('far')).toBeNull();
    expect(service.hosts().map(({ id }) => id)).toEqual(['near']);
    const heard = [libvirt.seen.length, docker.seen.length];
    libvirt.release();
    docker.release();
    expect([libvirt.seen.length, docker.seen.length]).toEqual(heard);
  });

  it('knows the agent hosts, and tells when they changed', async () => {
    const far = {
      id: 'far',
      name: 'far',
      enabled: true,
      docker: true,
      remoteDesktops: false,
      services: null,
    };
    expect(service.hosts()).toEqual([far]);
    const changed = vi.fn();
    const unsubscribe = service.subscribeHosts(changed);

    await service.hostsChanged();
    expect(changed).not.toHaveBeenCalled();

    await addHost('kvm', 'ssh');
    await db.query(
      `UPDATE libvirt_hosts SET name = 'Far', enabled = 0 WHERE id = 'far'`,
    );
    await service.hostsChanged();
    expect(changed).toHaveBeenCalledTimes(1);
    expect(service.hosts()).toEqual([{ ...far, name: 'Far', enabled: false }]);

    unsubscribe();
    await removeHost('far');
    expect(service.hosts()).toEqual([]);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('has no hosts to follow while agents are off, and still answers them', async () => {
    await service.issueToken('far', rebroid.address);
    await service.onModuleDestroy();
    areAgentsOn = false;
    await boot();

    expect(service.hosts()).toEqual([]);
    // The link tells the agent why it is turned away, which it is not told by a path that is not there.
    expect(await isOpen(rebroid.address)).toBe(true);

    areAgentsOn = true;
    expect(service.hosts().map(({ id }) => id)).toEqual(['far']);
  });

  it('knows what an agent serves when that could not be stored', async () => {
    const store = vi
      .spyOn(HostAgentsRepository.prototype, 'storeServices')
      .mockRejectedValue(new Error('disk full'));
    try {
      const changed = vi.fn();
      service.subscribeHosts(changed);
      accept('far');
      const { token } = await service.issueToken('far', rebroid.address);
      run(await enrol(token));
      await until(() => changed.mock.calls.length > 0);
      await service.hostsChanged();

      expect(service.hosts()[0].services).toEqual(['libvirt']);
      expect(store).toHaveBeenCalledTimes(1);
      expect(await db.query('SELECT services FROM host_agents')).toEqual([
        { services: null },
      ]);
    } finally {
      store.mockRestore();
    }
  });

  it('puts the origin an agent connects to into the token', async () => {
    const addressIn = async (address: string) => {
      const { token } = await service.issueToken('far', address);
      return readEnrolmentToken(token)?.address;
    };
    expect(await addressIn('[2001:db8::1]')).toBe('https://[2001:db8::1]');
    expect(await addressIn('Rebroid.example.com:8444')).toBe(
      'https://rebroid.example.com:8444',
    );
    expect(await addressIn('http://192.0.2.1:3000/')).toBe(
      'http://192.0.2.1:3000',
    );
  });

  it('takes the address of an agent from the edge', async () => {
    const receive = vi.fn((webSocket: { close(): void }) => webSocket.close());
    const edge = await serveHostAgents({ takesAgents: true, receive } as never);
    const open = async (headers: Record<string, string>) => {
      const socket = connect(edge.port, '127.0.0.1');
      const lines = Object.entries({
        Host: 'rebroid',
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': 'AAAAAAAAAAAAAAAAAAAAAA==',
        ...headers,
      }).map(([name, value]) => `${name}: ${value}`);
      socket.write(
        [`GET ${AGENT_PATH} HTTP/1.1`, ...lines, '', ''].join('\r\n'),
      );
      await once(socket, 'data');
      socket.destroy();
      return receive.mock.lastCall?.at(1);
    };
    expect(await open({ 'X-Real-IP': '192.0.2.7' })).toBe('192.0.2.7');
    expect(await open({ 'X-Real-IP': 'nonsense' })).toBe('127.0.0.1');
    expect(await open({})).toBe('127.0.0.1');
    await edge.close();
  });

  it('answers 503 for a token without a keyring and changes nothing', async () => {
    setWorkflowKeyring(null);
    delete process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE;

    await expect(
      service.issueToken('far', rebroid.address),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);

    expect(await db.query('SELECT * FROM agent_authority')).toEqual([]);
    expect(await db.query('SELECT * FROM host_agents')).toEqual([]);
  });

  it('keeps the agents when the keyring is back before the next token', async () => {
    // The agent waits a second before it tries again.
    shortenDelays();
    await addHost('near');
    const { token } = await service.issueToken('far', rebroid.address);
    accept('far');
    run(await enrol(token));
    await until(() => service.connectedAgent('far') !== null);
    await service.onModuleDestroy();
    const authority = await db.query('SELECT * FROM agent_authority');

    setWorkflowKeyring(null);
    await boot();
    expect(accept('far').seen).toEqual(['link-unavailable']);

    setWorkflowKeyring('a'.repeat(64));
    await service.issueToken('near', rebroid.address);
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
    const { token } = await service.issueToken('far', rebroid.address);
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

    await service.issueToken('far', rebroid.address);
    await removeHost('far');
    expect(service.openEnrolment('far')).toBeNull();
  });

  it('replaces an authority the keyring cannot open with the next token', async () => {
    await addHost('near');
    await service.issueToken('near', rebroid.address);
    accept('far');
    const old = await service.issueToken('far', rebroid.address);
    await until(() => isOpen(rebroid.address));
    run(await enrol(old.token));
    await until(() => service.connectedAgent('far') !== null);
    await service.onModuleDestroy();
    const hosts = await db.query('SELECT id FROM libvirt_hosts ORDER BY id');

    setWorkflowKeyring('b'.repeat(64));
    await boot();
    const far = accept('far');
    const near = accept('near');
    expect(far.seen).toEqual(['link-unavailable']);
    expect(await isOpen(rebroid.address)).toBe(false);

    const { token } = await service.issueToken('far', rebroid.address);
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
