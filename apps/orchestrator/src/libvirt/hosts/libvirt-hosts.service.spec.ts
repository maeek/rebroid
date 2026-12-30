import { Logger } from '@nestjs/common';
import { createLocalLibvirt } from '@rebroid/libvirt-adapter';
import type { HostState } from '@rebroid/libvirt-adapter/contracts';
import {
  FakeTransport,
  openEventClients,
} from '@rebroid/libvirt-adapter/testing';
import { parse } from 'yaml';
import type { LibvirtHost } from '../persistence/libvirt-host.entity';
import { LibvirtHostsService } from './libvirt-hosts.service';

const localRecord = (overrides: Partial<LibvirtHost> = {}): LibvirtHost => ({
  id: 'local',
  kind: 'local',
  name: 'This host',
  color: 'blue',
  enabled: true,
  virtualMachines: true,
  docker: true,
  address: null,
  port: null,
  username: null,
  pinnedFingerprint: null,
  publicKey: null,
  sealedPrivateKey: null,
  pendingPublicKey: null,
  pendingSealedPrivateKey: null,
  keyAuthorized: false,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  ...overrides,
});

const agentRecord = (overrides: Partial<LibvirtHost> = {}): LibvirtHost =>
  localRecord({ id: 'far', kind: 'agent', name: 'Far', ...overrides });

const expiresAt = new Date('2026-12-22T11:00:00.000Z');

const setup = (
  options: {
    localHostEnabled?: boolean;
    featureOn?: boolean;
  } = {},
) => {
  const featureSubscribers = new Set<() => void>();
  let featureOn = options.featureOn ?? false;
  const records: LibvirtHost[] = [];
  const transport = new FakeTransport();
  openEventClients(transport);
  const config = {
    get: (key: string) =>
      key === 'app.libvirt.localHostEnabled'
        ? (options.localHostEnabled ?? true)
        : undefined,
    getOrThrow: () => 'registry.example/host-agent:v1.2.3',
  };
  const agents = {
    accept: jest.fn(),
    consumer: jest.fn(),
    hosts: jest.fn(),
    localHostName: jest.fn().mockReturnValue(null),
    subscribeHosts: jest.fn(),
    hostsChanged: jest.fn().mockResolvedValue(undefined),
    connectedAgent: jest.fn().mockReturnValue(null),
    openEnrolment: jest.fn().mockReturnValue(null),
    issueToken: jest.fn().mockResolvedValue({ token: 'rbh1_x', expiresAt }),
    hostRemoved: jest.fn().mockResolvedValue(undefined),
    close: jest.fn().mockResolvedValue(undefined),
  };
  const find = (id: string) => records.find((record) => record.id === id);
  const repository = {
    syncLocalHost: jest.fn(async (enabled: boolean) => {
      const existing = find('local');
      if (existing) existing.enabled = enabled;
      else if (enabled) records.push(localRecord());
    }),
    list: async () => records.map((record) => ({ ...record })),
    findById: async (id: string) => find(id) ?? null,
    createAgentHost: async (name: string, virtualMachines: boolean) => {
      records.push(agentRecord({ id: 'new', name, virtualMachines }));
      return 'new';
    },
    update: async (id: string, changes: Partial<LibvirtHost>) => {
      // As the database does, which leaves out what is undefined.
      const given = Object.entries(changes).filter(
        ([, value]) => value !== undefined,
      );
      Object.assign(find(id) as LibvirtHost, Object.fromEntries(given));
    },
    remove: async (id: string) => {
      records.splice(
        records.findIndex((record) => record.id === id),
        1,
      );
    },
  };
  const features = {
    isEnabled: () => featureOn,
    subscribe: (subscriber: () => void) => {
      featureSubscribers.add(subscriber);
      return () => featureSubscribers.delete(subscriber);
    },
  };
  const metrics = {
    hostState: jest.fn(),
    pool: jest.fn(),
    call: jest.fn(),
    forget: jest.fn(),
  };
  const service = new LibvirtHostsService(
    config as never,
    repository as never,
    features as never,
    metrics as never,
    agents,
    (record) =>
      createLocalLibvirt({
        hostId: record.id,
        socketDir: '/nonexistent',
        consoleSocketDirs: [],
        transport,
      }),
    undefined as never,
    { forget: jest.fn() } as never,
  );
  const settle = () => jest.advanceTimersByTimeAsync(0);
  const boot = async () => {
    await service.onApplicationBootstrap();
    await settle();
  };
  const setFeature = async (on: boolean) => {
    featureOn = on;
    featureSubscribers.forEach((subscriber) => subscriber());
    await settle();
  };
  return {
    service,
    transport,
    repository,
    metrics,
    agents,
    records,
    boot,
    setFeature,
  };
};

beforeEach(() => {
  Logger.overrideLogger(false);
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('LibvirtHostsService', () => {
  it('lists the local host as disabled without opening a connection while the feature is off', async () => {
    const { service, transport, boot } = setup({ featureOn: false });
    await boot();

    expect(service.list()).toEqual([
      {
        id: 'local',
        color: 'blue',
        name: 'This host',
        kind: 'local',
        enabled: true,
        virtualMachines: true,
        docker: true,
        agent: null,
        openEnrolment: null,
        ssh: null,
        state: { state: 'disabled' },
      },
    ]);
    expect(transport.opened).toHaveLength(0);
    await service.onModuleDestroy();
  });

  it('says whether its hosts were read, because the list is empty before', async () => {
    const { service, boot } = setup();
    expect(service.list()).toEqual([]);
    expect(service.isLoaded()).toBe(false);
    await boot();
    expect(service.list()).toHaveLength(1);
    expect(service.isLoaded()).toBe(true);
    await service.onModuleDestroy();
  });

  it('connects every enabled host when the feature is on and reports the state changes', async () => {
    const { service, boot, setFeature } = setup();
    await boot();
    const seen: Array<[string, HostState['state']]> = [];
    const changes: string[] = [];
    service.subscribe((hostId, state) => seen.push([hostId, state.state]));
    service.inventoryEvents.subscribe((change) =>
      changes.push(`${change.hostId}:${change.kind}`),
    );

    await setFeature(true);
    expect(service.list()[0].state.state).toBe('connected');
    expect(seen).toEqual([
      ['local', 'connecting'],
      ['local', 'connected'],
    ]);
    expect(changes).toEqual(['local:resynced']);
    await service.onModuleDestroy();
  });

  it('stops hosts and refuses calls when the feature is turned off, and connects again when it is turned on', async () => {
    const { service, transport, boot, setFeature } = setup({ featureOn: true });
    await boot();
    expect(service.list()[0].state.state).toBe('connected');
    expect(transport.live.length).toBeGreaterThan(0);

    await setFeature(false);
    expect(service.list()[0].state).toEqual({ state: 'disabled' });
    expect(transport.live).toHaveLength(0);
    await expect(
      service.portsOf('local').inventory.listNetworks('local'),
    ).rejects.toMatchObject({ kind: 'HostUnavailable' });

    await setFeature(true);
    expect(service.list()[0].state.state).toBe('connected');
    await service.onModuleDestroy();
    expect(transport.live).toHaveLength(0);
  });

  it('hides the local host while the deployment config leaves it off, but keeps its record', async () => {
    const { service, transport, records, repository, boot } = setup({
      localHostEnabled: false,
      featureOn: true,
    });
    records.push(localRecord());
    await boot();

    expect(service.list()).toEqual([]);
    expect(repository.syncLocalHost).toHaveBeenCalledWith(false);
    expect(records).toHaveLength(1);
    expect(transport.opened).toHaveLength(0);
    await service.onModuleDestroy();
  });

  it('lists the local host first and the others by name', async () => {
    const { service, records, boot } = setup();
    records.push(
      agentRecord({ id: '1', name: 'Zed' }),
      agentRecord({ id: '2', name: 'Alpha' }),
    );
    await boot();

    expect(service.list().map(({ name }) => name)).toEqual([
      'This host',
      'Alpha',
      'Zed',
    ]);
    await service.onModuleDestroy();
  });

  it('shows the agent of a host while it is linked, and renames and disables the host', async () => {
    const { service, records, agents, metrics, boot } = setup({
      featureOn: true,
    });
    records.push(agentRecord());
    const agent = { version: '1.2.3', address: '192.0.2.7', duplicate: null };
    agents.connectedAgent.mockImplementation((id: string) =>
      id === 'far' ? agent : null,
    );
    await boot();

    expect(service.list()).toMatchObject([
      { id: 'local', kind: 'local', agent: null },
      { id: 'far', kind: 'agent', agent, state: { state: 'connected' } },
    ]);
    expect(metrics.hostState).toHaveBeenLastCalledWith('far', 'connected');
    await expect(
      service.update('far', { name: 'Near', enabled: false }),
    ).resolves.toMatchObject({
      name: 'Near',
      enabled: false,
      state: { state: 'disabled' },
    });
    await service.onModuleDestroy();
  });

  it('leaves the virtual machines of an agent alone while they are turned off', async () => {
    const { service, records, boot } = setup({ featureOn: true });
    records.push(agentRecord());
    await boot();
    await expect(
      service.update('far', { virtualMachines: false }),
    ).resolves.toMatchObject({
      enabled: true,
      virtualMachines: false,
      docker: true,
      state: { state: 'disabled' },
    });
    const { state } = await service.update('far', { virtualMachines: true });
    expect(state.state).not.toBe('disabled');
    await service.onModuleDestroy();
  });

  it('adds an agent host with the command that enrols it', async () => {
    const { service, agents, boot } = setup({ featureOn: true });
    await boot();

    const { host, enrolment } = await service.createAgentHost({
      name: 'Far',
      address: 'rebroid.example.com',
      virtualMachines: true,
      docker: false,
    });

    expect(host).toMatchObject({ id: 'new', name: 'Far', kind: 'agent' });
    expect(service.list().map(({ id }) => id)).toEqual(['local', 'new']);
    expect(agents.issueToken).toHaveBeenCalledWith(
      'new',
      'rebroid.example.com',
    );
    expect(enrolment.expiresAt).toBe(expiresAt);
    expect(enrolment.command).toContain('-e REBROID_AGENT_TOKEN=rbh1_x ');
    expect(enrolment.command).toMatch(
      /^docker run .*registry\.example\/host-agent:v1\.2\.3$/s,
    );
    expect(parse(enrolment.compose)).toMatchObject({
      services: {
        'rebroid-host-agent': {
          image: 'registry.example/host-agent:v1.2.3',
          environment: { REBROID_AGENT_TOKEN: 'rbh1_x' },
        },
      },
      volumes: { 'rebroid-host-agent': null },
    });
    await expect(
      service.enrol('new', '192.0.2.1:9', { docker: false }),
    ).resolves.toEqual(enrolment);
    await service.onModuleDestroy();
  });

  it('shows the command without making a token', async () => {
    const { service, agents, boot } = setup({ featureOn: true });
    await boot();

    const { command, compose } = service.agentCommand({
      virtualMachines: true,
      docker: false,
    });

    expect(command).toContain('-e REBROID_AGENT_TOKEN=<token> ');
    expect(command).toContain('registry.example/host-agent:v1.2.3');
    expect(compose).toContain('REBROID_AGENT_TOKEN: <token>\n');
    expect(agents.issueToken).not.toHaveBeenCalled();
    await service.onModuleDestroy();
  });

  it('gives an agent libvirt and the Docker socket only where that was asked for', async () => {
    const { service, boot } = setup({ featureOn: true });
    await boot();
    const far = { name: 'Far', address: 'rebroid.example.com' };

    for (const [virtualMachines, docker] of [
      [true, true],
      [true, false],
      [false, true],
    ]) {
      const options = { virtualMachines, docker };
      const added = await service.createAgentHost({ ...far, ...options });
      expect(added.host.virtualMachines).toBe(virtualMachines);
      const commands = [
        service.agentCommand(options),
        added.enrolment,
        // What the host is for decides about libvirt in a later command.
        await service.enrol('new', far.address, { docker }),
      ];
      for (const { command, compose } of commands) {
        for (const text of [command, compose]) {
          expect(text.includes('docker.sock')).toBe(docker);
          expect(text.includes('/var/run/libvirt')).toBe(virtualMachines);
        }
      }
      await service.remove('new');
    }
    await service.onModuleDestroy();
  });

  it('keeps no host whose token could not be stored', async () => {
    const { service, agents, records, boot } = setup();
    await boot();
    agents.issueToken.mockRejectedValueOnce(new Error('no keyring'));

    await expect(
      service.createAgentHost({
        name: 'Far',
        address: 'rebroid.example.com',
        virtualMachines: true,
        docker: false,
      }),
    ).rejects.toThrow('no keyring');

    expect(records.map(({ id }) => id)).toEqual(['local']);
    expect(service.list().map(({ id }) => id)).toEqual(['local']);
    await service.onModuleDestroy();
  });

  it('has the agents read the hosts again after each change, and goes on when that fails', async () => {
    const { service, agents, records, boot } = setup({ featureOn: true });
    records.push(agentRecord());
    await boot();
    expect(agents.hostsChanged).toHaveBeenCalledTimes(1);

    agents.hostsChanged.mockRejectedValue(new Error('disk full'));
    await expect(
      service.update('far', { name: 'Near' }),
    ).resolves.toMatchObject({ name: 'Near' });
    await service.remove('far');

    expect(agents.hostsChanged).toHaveBeenCalledTimes(3);
    expect(service.list().map(({ id }) => id)).toEqual(['local']);
    await service.onModuleDestroy();
  });

  it('refuses to enrol, turn off or remove the local host, and an unknown one', async () => {
    const { service, boot } = setup();
    await boot();

    for (const act of [
      (id: string) => service.update(id, { name: 'X', enabled: false }),
      (id: string) => service.update(id, { virtualMachines: false }),
      (id: string) => service.update(id, { docker: false }),
      (id: string) => service.remove(id),
      (id: string) =>
        service.enrol(id, 'rebroid.example.com', { docker: false }),
      (id: string) => service.acceptHostKey(id, 'SHA256:x'),
      (id: string) => service.reconnect(id),
      (id: string) => service.getPublicKey(id),
      (id: string) => service.rekey(id),
    ]) {
      await expect(act('local')).rejects.toMatchObject({ kind: 'Unsupported' });
      await expect(act('unknown')).rejects.toMatchObject({ kind: 'NotFound' });
    }
    expect(() => service.portsOf('unknown')).toThrow(
      expect.objectContaining({ kind: 'NotFound' }),
    );
    await service.onModuleDestroy();
  });

  it('renames the local host and keeps its connection', async () => {
    const { service, boot } = setup({ featureOn: true });
    await boot();
    const states: string[] = [];
    service.subscribe((hostId, { state }) => states.push(`${hostId}:${state}`));

    await expect(
      service.update('local', { name: 'Basement', color: 'teal' }),
    ).resolves.toMatchObject({
      name: 'Basement',
      enabled: true,
      state: { state: 'connected' },
    });
    await service.refresh();

    expect(service.list()).toMatchObject([{ id: 'local', name: 'Basement' }]);
    expect(states).toEqual([]);
    await expect(
      service.update('local', { name: 'X', address: 'kvm.example.com' }),
    ).rejects.toMatchObject({ kind: 'Unsupported' });
    await service.onModuleDestroy();
  });

  it('does not rename a local host that the deployment config leaves off', async () => {
    const { service, records, boot } = setup({ localHostEnabled: false });
    records.push(localRecord());
    await boot();

    await expect(
      service.update('local', { name: 'Basement' }),
    ).rejects.toMatchObject({ kind: 'Unsupported' });
    await service.onModuleDestroy();
  });

  it('has nothing of SSH for an agent host', async () => {
    const { service, records, boot } = setup();
    records.push(agentRecord());
    await boot();

    for (const refused of [
      service.update('far', { name: 'Near', address: 'kvm.example.com' }),
      service.acceptHostKey('far', 'SHA256:x'),
      service.reconnect('far'),
      service.getPublicKey('far'),
      service.rekey('far'),
    ]) {
      await expect(refused).rejects.toMatchObject({ kind: 'Unsupported' });
    }
    expect(service.list()[1]).toMatchObject({ name: 'Far', ssh: null });
    expect(service.consoleStatus('far')).toEqual({
      lastFailure: null,
      sshSession: 'n/a',
    });
    await service.onModuleDestroy();
  });

  it('has forgotten a removed host by the time its disconnect is heard', async () => {
    const { service, records, metrics, agents, boot } = setup({
      featureOn: true,
    });
    records.push(agentRecord());
    await boot();
    const seen: Array<[string, HostState['state']]> = [];
    service.subscribe((hostId, state) => seen.push([hostId, state.state]));
    const listedAtDisconnect: string[][] = [];
    service.inventoryEvents.subscribe((change) => {
      if (change.kind === 'disconnected') {
        listedAtDisconnect.push(service.list().map((host) => host.id));
      }
    });

    await service.remove('far');

    expect(listedAtDisconnect).toEqual([['local']]);
    expect(seen).toContainEqual(['far', 'disabled']);
    expect(metrics.forget).toHaveBeenCalledWith('far');
    expect(agents.hostRemoved).toHaveBeenCalledWith('far');
    expect(() => service.portsOf('far')).toThrow(
      expect.objectContaining({ kind: 'NotFound' }),
    );
    await service.onModuleDestroy();
  });

  it('keeps going when a listener throws', async () => {
    const { service, boot, setFeature } = setup();
    await boot();
    const seen: string[] = [];
    service.subscribe(() => {
      throw new Error('listener');
    });
    service.subscribe((_hostId, state) => seen.push(state.state));

    await setFeature(true);
    expect(seen).toEqual(['connecting', 'connected']);
    await service.onModuleDestroy();
  });
});
