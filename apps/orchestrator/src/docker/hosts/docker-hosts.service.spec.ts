import {
  AgentLinkError,
  type AgentSession,
  type AgentStatus,
} from '@rebroid/agent-protocol';
import {
  EngineError,
  LOCAL_ENGINE_HOST,
  type EngineInfo,
} from '@rebroid/engine-adapter/contracts';
import { fakeEnginePorts } from '@rebroid/engine-adapter/testing';
import { PassThrough } from 'node:stream';
import type { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import type {
  AgentHostRecord,
  HostAgentsPort,
} from '../../host-agents/contracts/host-agents.port';
import { DockerHostsService } from './docker-hosts.service';

const info: EngineInfo = {
  name: 'attic',
  serverVersion: '29.1.0',
  operatingSystem: 'Ubuntu 26.04 LTS',
  architecture: 'aarch64',
  kernelVersion: null,
  cpus: 4,
  memoryBytes: null,
};

const host = (
  id: string,
  overrides: Partial<AgentHostRecord> = {},
): AgentHostRecord => ({
  id,
  name: id,
  enabled: true,
  docker: true,
  services: ['libvirt', 'engine'],
  ...overrides,
});

/** A session whose feed and answers a test writes. */
const openSession = (services = ['libvirt', 'engine']) => {
  let send: (frame: unknown) => void = () => undefined;
  const session = {
    version: 'v1',
    address: '192.0.2.1',
    operations: null,
    services,
    call: jest.fn<
      ReturnType<AgentSession['call']>,
      Parameters<AgentSession['call']>
    >(),
    openDuplex: jest.fn<
      ReturnType<AgentSession['openDuplex']>,
      Parameters<AgentSession['openDuplex']>
    >(),
    upload: jest.fn(),
    watch: (_name: string, { frame }: Parameters<AgentSession['watch']>[1]) => {
      send = frame;
      return () => undefined;
    },
  } satisfies AgentSession;
  return { session, send: (frame: unknown) => send(frame) };
};

/** The hosts with an agent, and who follows them. */
class FakeAgents {
  records: AgentHostRecord[] = [];
  readonly followed = new Map<string, (status: AgentStatus) => void>();
  readonly #listeners = new Set<() => void>();
  readonly close = jest.fn().mockResolvedValue(undefined);

  hosts = () => this.records;

  consumer = (name: string) => {
    expect(name).toBe('engine');
    return {
      accept: (hostId: string, listener: (status: AgentStatus) => void) => {
        this.followed.set(hostId, listener);
        listener({ status: 'connecting' });
        return () => {
          this.followed.delete(hostId);
        };
      },
    };
  };

  localName: string | null = null;
  localHostName = () => this.localName;

  subscribeHosts = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  change(...records: AgentHostRecord[]) {
    this.records = records;
    for (const listener of this.#listeners) listener();
  }

  tell(hostId: string, status: AgentStatus) {
    this.followed.get(hostId)?.(status);
  }

  connect(hostId: string, opened = openSession()) {
    const { session, send } = opened;
    this.tell(hostId, { status: 'connected', session, duplicate: null });
    send({ type: 'engine', state: 'connected', info });
    return session;
  }
}

const setup = (isOn = true) => {
  const agents = new FakeAgents();
  const subscribers = new Set<() => void>();
  const feature = { isOn };
  const local = fakeEnginePorts();
  const service = new DockerHostsService(
    agents as unknown as HostAgentsPort,
    {
      isEnabled: (key: string) => key === 'feature.docker' && feature.isOn,
      subscribe: (listener: () => void) => {
        subscribers.add(listener);
        return () => subscribers.delete(listener);
      },
    } as unknown as FeatureFlagsService,
    local.ports,
    { readForPage: (read) => read() },
  );
  const setFeature = (next: boolean) => {
    feature.isOn = next;
    for (const listener of subscribers) listener();
  };
  return { service, agents, local, setFeature };
};

const ref = { hostId: 'attic', id: 'db' };

afterEach(() => jest.restoreAllMocks());

describe(DockerHostsService.name, () => {
  it('follows the enabled hosts only while the Docker feature is on', () => {
    const { service, agents, setFeature } = setup(false);
    agents.records = [host('attic'), host('cellar', { enabled: false })];
    service.onApplicationBootstrap();
    expect([...agents.followed.keys()]).toEqual([]);

    setFeature(true);
    setFeature(true);
    expect([...agents.followed.keys()]).toEqual(['attic']);
    agents.connect('attic');
    expect(service.remote('attic').ports).toBeDefined();

    setFeature(false);
    expect([...agents.followed.keys()]).toEqual([]);
    expect(() => service.remote('attic')).toThrow(
      expect.objectContaining({ rejection: 'not_found' }),
    );
  });

  it('follows hosts that are added, removed, enabled and disabled', () => {
    const { service, agents } = setup();
    service.onApplicationBootstrap();
    agents.change(host('attic', { services: null }), host('cellar'));
    expect([...agents.followed.keys()]).toEqual(['attic', 'cellar']);

    agents.connect('attic');
    agents.change(host('attic', { name: 'Attic' }), host('shed'));
    expect([...agents.followed.keys()]).toEqual(['attic', 'shed']);
    // A new name is not a new connection.
    expect(service.remote('attic').ports).toBeDefined();

    agents.change(host('attic', { enabled: false }), host('shed'));
    expect([...agents.followed.keys()]).toEqual(['shed']);
  });

  it('leaves out the engine of an agent whose Docker is turned off', async () => {
    const { service, agents } = setup();
    agents.records = [host('attic')];
    service.onApplicationBootstrap();
    agents.connect('attic');
    agents.change(host('attic', { docker: false }));
    expect([...agents.followed.keys()]).toEqual([]);
    expect((await service.list()).map(({ id }) => id)).toEqual(['local']);
    expect(() => service.remote('attic')).toThrow(
      expect.objectContaining({ rejection: 'not_found' }),
    );
  });

  it('knows a host also while it is off', () => {
    const { service, agents } = setup();
    agents.change(host('attic', { enabled: false }));
    expect(service.isKnown(LOCAL_ENGINE_HOST)).toBe(true);
    expect(service.isKnown('attic')).toBe(true);
    expect(service.isKnown('cellar')).toBe(false);
  });

  it('ends the link before it stops the hosts, and follows nothing after that', async () => {
    const { service, agents, setFeature } = setup();
    agents.records = [host('attic')];
    service.onApplicationBootstrap();
    agents.close.mockImplementation(async () => {
      expect([...agents.followed.keys()]).toEqual(['attic']);
    });
    await service.onModuleDestroy();
    expect(agents.close).toHaveBeenCalledTimes(1);
    setFeature(true);
    agents.change(host('attic'), host('cellar'));
    expect([...agents.followed.keys()]).toEqual([]);
  });

  describe('list', () => {
    it('has the local host first, then by name those with an engine', async () => {
      const { service, agents } = setup();
      agents.records = [
        host('b', { name: 'Shed' }),
        host('a', { name: 'Attic' }),
        host('c', { name: 'Only machines', services: ['libvirt'] }),
        host('d', { name: 'Never connected', services: null }),
        host('e', { name: 'Off', enabled: false }),
      ];
      service.onApplicationBootstrap();
      agents.connect('a');
      await expect(service.list()).resolves.toEqual([
        {
          id: LOCAL_ENGINE_HOST,
          name: 'This host',
          isLocal: true,
          state: 'connected',
          reason: null,
          since: null,
          engine: {
            serverVersion: '29.1.0',
            operatingSystem: 'Ubuntu 26.04 LTS',
            architecture: 'x86_64',
          },
        },
        {
          id: 'a',
          name: 'Attic',
          isLocal: false,
          state: 'connected',
          reason: null,
          since: expect.any(String),
          engine: {
            serverVersion: '29.1.0',
            operatingSystem: 'Ubuntu 26.04 LTS',
            architecture: 'aarch64',
          },
        },
        {
          id: 'b',
          name: 'Shed',
          isLocal: false,
          state: 'connecting',
          reason: null,
          since: null,
          engine: null,
        },
      ]);
    });

    it('keeps a host that is away, by what its agent served before', async () => {
      const { service, agents } = setup();
      agents.records = [host('attic')];
      service.onApplicationBootstrap();
      agents.tell('attic', { status: 'disconnected' });
      const [, attic] = await service.list();
      expect(attic).toMatchObject({
        id: 'attic',
        state: 'unreachable',
        reason: "The host's agent is not connected.",
        since: expect.any(String),
        engine: null,
      });
    });

    it('does not fail with the local engine, nor quote it', async () => {
      const { service, agents, local } = setup();
      agents.records = [host('attic')];
      service.onApplicationBootstrap();
      agents.tell('attic', { status: 'incompatible' });
      local.fail(
        'system.info',
        new EngineError('unavailable', undefined, {
          cause: new Error('connect ENOENT /var/run/docker.sock'),
        }),
      );
      await expect(service.list()).resolves.toEqual([
        expect.objectContaining({
          id: LOCAL_ENGINE_HOST,
          state: 'unreachable',
          reason: 'The container engine is unavailable.',
          engine: null,
        }),
        expect.objectContaining({ id: 'attic', state: 'unsupported' }),
      ]);
    });
  });

  describe('engine', () => {
    it("describes Rebroid's own engine", async () => {
      const { service } = setup();
      await expect(service.engine(LOCAL_ENGINE_HOST)).resolves.toMatchObject({
        hostname: 'engine-host',
        storageDriver: 'overlayfs',
        details: { securityOptions: ['seccomp'], usesProxy: false },
      });
    });

    it('asks the agent now, and says when it is too old for the details', async () => {
      const { service, agents } = setup();
      agents.records = [host('attic')];
      service.onApplicationBootstrap();
      const session = agents.connect('attic');
      session.call.mockResolvedValue({
        result: { ...info, serverVersion: '29.2.0' },
        offsetMs: 0,
      });
      await expect(service.engine('attic')).resolves.toEqual({
        hostname: 'attic',
        serverVersion: '29.2.0',
        operatingSystem: 'Ubuntu 26.04 LTS',
        architecture: 'aarch64',
        kernelVersion: null,
        cpus: 4,
        memoryBytes: null,
        dataRoot: null,
        storageDriver: null,
        details: null,
      });
    });

    it('refuses a host that is away', async () => {
      const { service, agents } = setup();
      agents.records = [host('attic')];
      service.onApplicationBootstrap();
      agents.tell('attic', { status: 'disconnected' });
      await expect(service.engine('attic')).rejects.toMatchObject({
        rejection: 'unavailable',
      });
    });
  });

  describe('remote', () => {
    it('refuses a host that is unknown', () => {
      const { service } = setup();
      service.onApplicationBootstrap();
      for (const id of [LOCAL_ENGINE_HOST, 'attic'])
        expect(() => service.remote(id)).toThrow(
          expect.objectContaining({
            rejection: 'not_found',
            message: 'There is no Docker host with this id.',
          }),
        );
    });

    it.each([
      ['connecting', 'The container engine is unavailable.'],
      ['disconnected', "The host's agent is not connected."],
      ['incompatible', "The host's agent does not work with this version."],
    ] as const)('refuses a host that is %s', (status, message) => {
      const { service, agents } = setup();
      agents.records = [host('attic')];
      service.onApplicationBootstrap();
      agents.tell('attic', { status });
      expect(() => service.remote('attic')).toThrow(
        expect.objectContaining({ rejection: 'unavailable', message }),
      );
    });

    it('fails a request whose host is removed meanwhile, and does not send it again', async () => {
      const { service, agents } = setup();
      agents.records = [host('attic')];
      service.onApplicationBootstrap();
      const session = agents.connect('attic');
      let lose: (error: Error) => void = () => undefined;
      session.call.mockReturnValue(
        new Promise((_, reject) => {
          lose = reject;
        }),
      );
      const { ports } = service.remote('attic');
      const stopping = ports.containers.stop(ref);

      agents.change();
      lose(new AgentLinkError('lost'));
      await expect(stopping).rejects.toMatchObject({ kind: 'connection-lost' });
      expect(session.call).toHaveBeenCalledTimes(1);
      expect(() => service.remote('attic')).toThrow(
        expect.objectContaining({ rejection: 'not_found' }),
      );
      // Whoever still has the ports of the host reaches nothing with them.
      await expect(ports.containers.stop(ref)).rejects.toMatchObject({
        kind: 'unavailable',
      });
      expect(session.call).toHaveBeenCalledTimes(1);
    });
  });

  describe('readRemoteLogs', () => {
    const request = { tail: 20, sinceSeconds: null };
    const connected = () => {
      const { service, agents } = setup();
      agents.records = [host('attic')];
      service.onApplicationBootstrap();
      return { service, session: agents.connect('attic') };
    };

    it('reads the lines with their times', async () => {
      const { service, session } = connected();
      const log = new PassThrough();
      log.end('2026-01-01T00:00:00.000000000Z Ready.\n');
      session.openDuplex.mockResolvedValue(log);
      await expect(
        service.readRemoteLogs(ref, request, 1_000),
      ).resolves.toEqual([
        {
          stream: 'stdout',
          timestamp: '2026-01-01T00:00:00.000000000Z',
          text: 'Ready.',
        },
      ]);
      expect(session.openDuplex).toHaveBeenCalledWith(
        'engine.containers.openLogs',
        [ref, request],
        expect.anything(),
      );
    });

    it('ends a log over the limit', async () => {
      const { service, session } = connected();
      const log = new PassThrough();
      log.write('x'.repeat(2_000));
      session.openDuplex.mockResolvedValue(log);
      await expect(
        service.readRemoteLogs(ref, request, 1_000),
      ).rejects.toMatchObject({
        kind: 'too-large',
        message: 'The container log tail exceeds the read limit.',
      });
      expect(log.destroyed).toBe(true);
    });

    it('does not wait for a log that stands still', async () => {
      const { service, session } = connected();
      const controller = new AbortController();
      jest.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal);
      session.openDuplex.mockResolvedValue(new PassThrough());
      const reading = service.readRemoteLogs(ref, request, 1_000);
      await new Promise((resolve) => setImmediate(resolve));
      controller.abort(new DOMException('Too late.', 'TimeoutError'));
      await expect(reading).rejects.toMatchObject({ kind: 'timeout' });
    });
  });
});
