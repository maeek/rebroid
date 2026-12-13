import type { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { orchestratorMigrations } from '../../database/migrations';
import type {
  DockerEgressAdapterHealth,
  DockerEgressAdapterPort,
  DockerEgressAdapterRequest,
} from '../../docker/contracts/docker-egress-adapter.port';
import type {
  DockerContainerInterface,
  DockerContainerWatchEvent,
  DockerEgressNetwork,
  DockerEgressNetworksPort,
} from '../../docker/contracts/docker-egress-networks.port';
import type { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { EgressGateway } from '../persistence/egress-gateway.entity';
import { EgressGatewaysRepository } from '../persistence/egress-gateways.repository';
import type { EgressGatewayAvailabilityService } from './egress-gateway-availability.service';
import { EgressGatewayDevicesService } from './egress-gateway-devices.service';
import type { EgressGatewayEventsService } from './egress-gateway-events.service';
import {
  EGRESS_HEALTH_POLL_MS,
  EgressGatewaySupervisorService,
} from './egress-gateway-supervisor.service';
import { EgressGatewaysService } from './egress-gateways.service';

const start = Date.parse('2026-12-13T10:00:00Z');

interface FakeContainer {
  id: string;
  running: boolean;
  interfaces: DockerContainerInterface[];
}

/** An engine with named containers, egress networks and one adapter per gateway. */
class FakeEngine {
  containers = new Map<string, FakeContainer>();
  networks = new Map<string, DockerEgressNetwork & { gatewayId: string }>();
  adapters = new Map<string, DockerEgressAdapterRequest>();
  adapterRuns: DockerEgressAdapterRequest[] = [];
  adapterHealth: (
    gatewayId: string,
  ) => Pick<DockerEgressAdapterHealth, 'health' | 'status'> = () => ({
    health: 'healthy',
    status: {
      rules: true,
      route: 'tunnel',
      replyRoute: true,
      forwarding: true,
      checkedAt: new Date().toISOString(),
    },
  });
  exitIpTests: string[] = [];
  watchers = new Map<string, Set<(event: DockerContainerWatchEvent) => void>>();
  private subnets = 0;

  addContainer(name: string, id: string) {
    this.containers.set(name, {
      id,
      running: true,
      interfaces: [
        { networkName: 'vpn_default', mac: `02:00:00:00:00:${id}`, ip: null },
      ],
    });
  }

  emit(name: string, event: DockerContainerWatchEvent) {
    for (const listener of this.watchers.get(name) ?? []) listener(event);
  }

  readonly networksPort: DockerEgressNetworksPort = {
    egressNetworkName: (gatewayId) => `rebroid-egress-${gatewayId.slice(0, 8)}`,
    egressBridgeName: (slot) => `rbeg${slot}`,
    createEgressNetwork: async ({ gatewayId, networkName, bridgeName }) => {
      const existing = this.networks.get(networkName);
      if (existing) return existing;
      this.subnets += 1;
      const network = {
        id: `net-${this.subnets}`,
        name: networkName,
        subnet: `172.30.${this.subnets}.0/24`,
        hostIp: `172.30.${this.subnets}.1`,
        vpnContainerIp: `172.30.${this.subnets}.2`,
        bridgeInterface: bridgeName,
        gatewayId,
      };
      this.networks.set(networkName, network);
      return network;
    },
    inspectEgressNetwork: async (name) => this.networks.get(name) ?? null,
    removeEgressNetwork: async (name) => {
      for (const container of this.containers.values())
        container.interfaces = container.interfaces.filter(
          (item) => item.networkName !== name,
        );
      this.networks.delete(name);
    },
    attachContainer: async (containerId, networkName, ip) => {
      const container = [...this.containers.values()].find(
        (item) => item.id === containerId,
      );
      if (!container || !this.networks.has(networkName))
        throw new Error('no such container or network');
      container.interfaces = container.interfaces.filter(
        (item) => item.networkName !== networkName,
      );
      container.interfaces.push({
        networkName,
        mac: `02:42:ac:1e:00:${containerId}`,
        ip,
      });
    },
    detachContainer: async () => undefined,
    getBridgeInterface: async () => null,
    getContainerInterfaces: async (containerId) =>
      [...this.containers.values()].find((item) => item.id === containerId)
        ?.interfaces ?? [],
    findContainerByName: async (name) => {
      const container = this.containers.get(name);
      return container
        ? {
            id: container.id,
            name,
            image: 'qmcgaw/gluetun',
            state: container.running ? 'running' : 'exited',
            running: container.running,
          }
        : null;
    },
    listCandidateContainers: async () =>
      [...this.containers.entries()]
        .filter(([, container]) => container.running)
        .map(([name, container]) => ({
          id: container.id,
          name,
          image: 'qmcgaw/gluetun',
          state: 'running',
        })),
    watchContainerEvents: (name, listener) => {
      const listeners = this.watchers.get(name) ?? new Set();
      listeners.add(listener);
      this.watchers.set(name, listeners);
      return () => listeners.delete(listener);
    },
  };

  readonly adapterPort: DockerEgressAdapterPort = {
    adapterContainerName: (gatewayId) => `rebroid-egress-adapter-${gatewayId}`,
    ensureImage: async () => undefined,
    runAdapter: async (request) => {
      this.adapters.set(request.gatewayId, request);
      this.adapterRuns.push(request);
      return { containerId: `adapter-${this.adapterRuns.length}` };
    },
    removeAdapter: async (gatewayId) => {
      this.adapters.delete(gatewayId);
    },
    readHealth: async (gatewayId) => {
      const request = this.adapters.get(gatewayId);
      const vpn = [...this.containers.values()].find(
        (item) => item.id === request?.vpnContainerId,
      );
      if (!request || !vpn?.running) {
        return {
          containerId: null,
          state: 'missing',
          health: null,
          status: null,
          vpnContainerId: null,
        };
      }
      return {
        containerId: 'adapter',
        state: 'running',
        vpnContainerId: request.vpnContainerId,
        ...this.adapterHealth(gatewayId),
      };
    },
    testExitIp: async (gatewayId, url) => {
      this.exitIpTests.push(url);
      if (!this.adapters.has(gatewayId)) throw new Error('not running');
      return { ip: '185.65.134.1', country: 'SE' };
    },
  };
}

describe('EgressGatewaysService', () => {
  let db: DataSource;
  let engine: FakeEngine;
  let supervisor: EgressGatewaySupervisorService;
  let service: EgressGatewaysService;
  let repository: EgressGatewaysRepository;
  let pendingRestores: Map<string, string>;
  let egressEnabled: boolean;
  const featureListeners = new Set<() => void>();
  const features = {
    assertEnabled: jest.fn(),
    isEnabled: () => egressEnabled,
    subscribe: (listener: () => void) => {
      featureListeners.add(listener);
      return () => featureListeners.delete(listener);
    },
  } as unknown as FeatureFlagsService;
  const setEgressEnabled = async (enabled: boolean) => {
    egressEnabled = enabled;
    for (const listener of featureListeners) listener();
    await advance(0);
  };
  let availability: { available: boolean; reason: string | null };
  const containerReplaced = jest.fn();
  const reapply = jest.fn<Promise<void>, [string]>();

  const build = async () => {
    repository = new EgressGatewaysRepository(db.getRepository(EgressGateway));
    const devices = new EgressGatewayDevicesService();
    supervisor = new EgressGatewaySupervisorService(
      repository,
      engine.networksPort,
      engine.adapterPort,
      { containerReplaced } as unknown as EgressGatewayEventsService,
      features,
    );
    service = new EgressGatewaysService(
      repository,
      supervisor,
      {
        availability: async () => availability,
      } as EgressGatewayAvailabilityService,
      devices,
      features,
      {
        getOrThrow: () => 'https://exit.example/json',
      } as unknown as ConfigService,
      engine.networksPort,
      engine.adapterPort,
    );
    service.registerRouteReapplier(reapply);
    const deviceRows = (where: string, values: unknown[] = []) =>
      db.query(
        `SELECT id, name, egressGatewayId FROM android_devices WHERE ${where} ORDER BY name`,
        values,
      ) as Promise<
        Array<{ id: string; name: string; egressGatewayId: string | null }>
      >;
    service.registerRoutedDevices({
      listRouted: async (gatewayId) =>
        (
          await (gatewayId === undefined
            ? deviceRows('egressGatewayId IS NOT NULL')
            : deviceRows('egressGatewayId = ?', [gatewayId]))
        ).map(({ id, name }) => ({ id, name })),
      countRouted: async () => {
        const counts = new Map<string, number>();
        for (const { egressGatewayId } of await deviceRows(
          'egressGatewayId IS NOT NULL',
        ))
          counts.set(egressGatewayId!, (counts.get(egressGatewayId!) ?? 0) + 1);
        return counts;
      },
      findDevices: async (ids) =>
        (
          await deviceRows(`id IN (${ids.map(() => '?').join(', ')})`, [...ids])
        ).map(({ id, name }) => ({ id, name })),
    });
    service.registerPendingRestores(async (gatewayId) =>
      [...pendingRestores]
        .filter(
          ([, previous]) => gatewayId === undefined || previous === gatewayId,
        )
        .map(([deviceId]) => deviceId),
    );
    await supervisor.onApplicationBootstrap();
  };

  const addDevice = (id: string, name: string, gatewayId: string | null) =>
    db.query(
      `INSERT INTO android_devices
         (id, name, containerImage, containerName, networkName, volumeName, egressGatewayId)
       VALUES (?, ?, 'redroid', ?, ?, ?, ?)`,
      [id, name, `container-${id}`, `network-${id}`, `volume-${id}`, gatewayId],
    );

  const advance = (ms: number) => jest.advanceTimersByTimeAsync(ms);

  beforeEach(async () => {
    jest.useFakeTimers({
      now: start,
      doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
    });
    db = await new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: [EgressGateway],
      migrations: orchestratorMigrations,
      migrationsRun: true,
      prepareDatabase: (connection: { pragma(value: string): void }) =>
        connection.pragma('foreign_keys = ON'),
    }).initialize();
    engine = new FakeEngine();
    engine.addContainer('gluetun', 'aaa111');
    availability = { available: true, reason: null };
    pendingRestores = new Map();
    egressEnabled = true;
    containerReplaced.mockClear();
    reapply.mockClear();
    await build();
  });

  afterEach(async () => {
    supervisor.onModuleDestroy();
    jest.useRealTimers();
    await db.destroy();
  });

  const createGateway = () =>
    service.create({ name: 'Sweden VPN', containerName: 'gluetun' });

  describe('create', () => {
    it('attaches the container with a fixed IP and starts the adapter in its namespace', async () => {
      const gateway = await createGateway();

      const network = engine.networks.get(
        engine.networksPort.egressNetworkName(gateway.id),
      )!;
      expect(network.bridgeInterface).toBe('rbeg0');
      expect(engine.containers.get('gluetun')!.interfaces).toContainEqual({
        networkName: network.name,
        mac: '02:42:ac:1e:00:aaa111',
        ip: network.vpnContainerIp,
      });
      expect(engine.adapterRuns).toEqual([
        {
          gatewayId: gateway.id,
          vpnContainerId: 'aaa111',
          egressMac: '02:42:ac:1e:00:aaa111',
          egressSubnet: network.subnet,
          egressHostIp: network.hostIp,
          dockerMacs: ['02:00:00:00:00:aaa111', '02:42:ac:1e:00:aaa111'],
        },
      ]);
      expect(gateway).toMatchObject({
        name: 'Sweden VPN',
        sourceType: 'container',
        containerName: 'gluetun',
        containerId: 'aaa111',
        state: 'reconnecting',
        lastExitIp: null,
        deviceCount: 0,
      });
      await expect(service.resolveEgressSection(gateway.id)).resolves.toEqual({
        gatewayId: gateway.id,
        gatewayIp: network.vpnContainerIp,
        egressBridge: 'rbeg0',
        table: 52000,
      });
    });

    it('gives each gateway its own route table slot and egress network', async () => {
      engine.addContainer('wireguard', 'bbb222');
      const first = await createGateway();
      const second = await service.create({
        name: 'Office',
        containerName: 'wireguard',
      });

      const sections = await Promise.all(
        [first, second].map(({ id }) => service.resolveEgressSection(id)),
      );
      expect(sections.map((section) => section?.table)).toEqual([52000, 52001]);
      expect(sections[0]?.gatewayIp).not.toBe(sections[1]?.gatewayIp);
    });

    it('refuses a container that is not running, a taken name or container, and an unavailable host', async () => {
      await createGateway();
      engine.addContainer('stopped', 'ccc333');
      engine.containers.get('stopped')!.running = false;

      await expect(
        service.create({ name: 'Other', containerName: 'stopped' }),
      ).rejects.toMatchObject({ response: { code: 'validation' } });
      await expect(
        service.create({ name: 'Sweden VPN', containerName: 'stopped' }),
      ).rejects.toMatchObject({ response: { code: 'conflict' } });
      await expect(
        service.create({ name: 'Other', containerName: 'gluetun' }),
      ).rejects.toMatchObject({
        response: { code: 'conflict', fields: ['containerName'] },
      });

      availability = { available: false, reason: 'Rootless engine.' };
      engine.addContainer('wireguard', 'bbb222');
      await expect(
        service.create({ name: 'Other', containerName: 'wireguard' }),
      ).rejects.toMatchObject({
        response: { code: 'unavailable', message: 'Rootless engine.' },
      });
      expect(engine.networks.size).toBe(1);
    });

    it('takes the next route table slot when another gateway took the free one meanwhile', async () => {
      engine.addContainer('wireguard', 'bbb222');
      await createGateway();
      jest.spyOn(repository, 'usedRouteTableSlots').mockResolvedValueOnce([]);

      const second = await service.create({
        name: 'Office',
        containerName: 'wireguard',
      });

      await expect(service.resolveEgressSection(second.id)).resolves.toEqual(
        expect.objectContaining({ table: 52001, egressBridge: 'rbeg1' }),
      );
      expect(
        [...engine.networks.values()].map((item) => item.gatewayId),
      ).toEqual([expect.any(String), second.id]);
    });

    it('refuses a container another gateway took meanwhile and removes the new network', async () => {
      await createGateway();
      jest.spyOn(repository, 'findByContainerName').mockResolvedValueOnce(null);

      await expect(
        service.create({ name: 'Other', containerName: 'gluetun' }),
      ).rejects.toMatchObject({
        response: { code: 'conflict', fields: ['containerName'] },
      });
      expect(engine.networks.size).toBe(1);
    });
  });

  describe('delete', () => {
    it('removes the adapter, the egress network and the record', async () => {
      const gateway = await createGateway();

      await service.delete(gateway.id);

      expect(engine.adapters.size).toBe(0);
      expect(engine.networks.size).toBe(0);
      await expect(service.getGateway(gateway.id)).resolves.toBeNull();
      expect(engine.watchers.get('gluetun')?.size).toBe(0);
    });

    it('is refused with the devices that use the gateway', async () => {
      const gateway = await createGateway();
      await addDevice('b', 'Banking', gateway.id);
      await addDevice('a', 'Shopping', gateway.id);

      const refusal = await service.delete(gateway.id).catch((error) => error);

      expect(refusal.getResponse()).toMatchObject({
        statusCode: 409,
        code: 'egress_gateway_in_use',
        details: {
          devices: [
            { id: 'b', name: 'Banking' },
            { id: 'a', name: 'Shopping' },
          ],
        },
      });
      expect(engine.adapters.size).toBe(1);
      expect(engine.networks.size).toBe(1);
      await expect(service.getGateway(gateway.id)).resolves.toMatchObject({
        deviceCount: 2,
      });
    });

    it('is refused while a pending run restore would route a device back through it', async () => {
      const gateway = await createGateway();
      await addDevice('m', 'Mail', null);
      pendingRestores.set('m', gateway.id);
      pendingRestores.set('removed', gateway.id);

      const refusal = await service.delete(gateway.id).catch((error) => error);

      expect(refusal.getResponse()).toMatchObject({
        code: 'egress_gateway_in_use',
        details: { devices: [{ id: 'm', name: 'Mail' }] },
      });
      expect(engine.networks.size).toBe(1);
      await expect(service.getGateway(gateway.id)).resolves.toMatchObject({
        deviceCount: 0,
      });
    });
  });

  it('describes gateways by id with their name and state', async () => {
    const gateway = await createGateway();

    await expect(
      service.describeGateways([gateway.id, gateway.id, 'missing']),
    ).resolves.toEqual(
      new Map([
        [
          gateway.id,
          { id: gateway.id, name: 'Sweden VPN', state: 'reconnecting' },
        ],
      ]),
    );
  });

  it('re-attaches a recreated container, re-creates the adapter and records the ID change', async () => {
    const gateway = await createGateway();
    const network = engine.networks.get(
      engine.networksPort.egressNetworkName(gateway.id),
    )!;

    // docker compose up --force-recreate: the new container is not on the egress network.
    engine.containers.delete('gluetun');
    engine.emit('gluetun', {
      type: 'container',
      action: 'destroy',
      containerId: 'aaa111',
      at: new Date().toISOString(),
    });
    engine.addContainer('gluetun', 'ddd444');
    engine.emit('gluetun', {
      type: 'container',
      action: 'create',
      containerId: 'ddd444',
      at: new Date().toISOString(),
    });
    engine.emit('gluetun', {
      type: 'container',
      action: 'start',
      containerId: 'ddd444',
      at: new Date().toISOString(),
    });
    await advance(1_000);

    expect(engine.containers.get('gluetun')!.interfaces).toContainEqual(
      expect.objectContaining({
        networkName: network.name,
        ip: network.vpnContainerIp,
      }),
    );
    expect(engine.adapterRuns.at(-1)).toMatchObject({
      vpnContainerId: 'ddd444',
      egressMac: '02:42:ac:1e:00:ddd444',
    });
    expect(containerReplaced).toHaveBeenCalledWith(
      expect.objectContaining({
        gatewayId: gateway.id,
        gatewayName: 'Sweden VPN',
        previousContainerId: 'aaa111',
        containerId: 'ddd444',
      }),
    );
    await expect(service.getGateway(gateway.id)).resolves.toMatchObject({
      containerId: 'ddd444',
    });
    // The gateway keeps its address, so routed devices need no new policy.
    expect(reapply).not.toHaveBeenCalled();
  });

  it('restarts the adapter when the container restarts in place', async () => {
    await createGateway();
    const container = engine.containers.get('gluetun')!;

    container.running = false;
    engine.emit('gluetun', {
      type: 'container',
      action: 'die',
      containerId: 'aaa111',
      at: new Date().toISOString(),
    });
    await advance(1_000);
    container.running = true;
    engine.emit('gluetun', {
      type: 'container',
      action: 'start',
      containerId: 'aaa111',
      at: new Date().toISOString(),
    });
    await advance(1_000);

    expect(engine.adapterRuns).toHaveLength(2);
    expect(containerReplaced).not.toHaveBeenCalled();
  });

  it('moves between states from the container and adapter health', async () => {
    const gateway = await createGateway();
    const state = async () => (await service.getGateway(gateway.id))?.state;
    expect(await state()).toBe('reconnecting');

    await advance(EGRESS_HEALTH_POLL_MS);
    expect(await state()).toBe('connected');

    engine.adapterHealth = () => ({
      health: 'unhealthy',
      status: {
        rules: true,
        route: 'docker',
        replyRoute: true,
        forwarding: true,
        checkedAt: new Date().toISOString(),
      },
    });
    await advance(EGRESS_HEALTH_POLL_MS);
    expect(await state()).toBe('reconnecting');
    await advance(25_000);
    expect(await state()).toBe('reconnecting');
    await advance(EGRESS_HEALTH_POLL_MS);
    expect(await state()).toBe('tunnel-down');

    engine.containers.get('gluetun')!.running = false;
    engine.emit('gluetun', {
      type: 'container',
      action: 'die',
      containerId: 'aaa111',
      at: new Date().toISOString(),
    });
    expect(await state()).toBe('container-stopped');
  });

  it('reports the tunnel down when the adapter cannot be started', async () => {
    engine.adapterPort.runAdapter = async () => {
      throw new Error('image build failed');
    };
    const gateway = await createGateway();
    expect(gateway.state).toBe('tunnel-down');
  });

  it('tests the exit IP only on request and stores the answer', async () => {
    const gateway = await createGateway();
    await advance(60_000);
    await service.list();
    expect(engine.exitIpTests).toEqual([]);

    const result = await service.testConnection(gateway.id);

    expect(engine.exitIpTests).toEqual(['https://exit.example/json']);
    expect(result).toEqual({
      exitIp: '185.65.134.1',
      country: 'SE',
      testedAt: new Date().toISOString(),
    });
    const { gateways } = await service.list();
    expect(gateways[0]).toMatchObject({
      lastExitIp: '185.65.134.1',
      lastExitCountry: 'SE',
      lastTestedAt: result.testedAt,
    });
  });

  it('re-discovers gateways at startup and re-applies device routes when it re-creates the egress network', async () => {
    const gateway = await createGateway();
    supervisor.onModuleDestroy();
    // A restored database on a new host: no egress network, the container not yet seen.
    engine.networks.clear();
    engine.adapters.clear();
    await db.query(
      'UPDATE egress_gateways SET lastContainerId = NULL WHERE id = ?',
      [gateway.id],
    );

    await build();
    await advance(0);

    expect(engine.networks.size).toBe(1);
    expect(engine.adapters.get(gateway.id)).toMatchObject({
      vpnContainerId: 'aaa111',
    });
    expect(reapply).toHaveBeenCalledWith(gateway.id);
    expect(containerReplaced).not.toHaveBeenCalled();
    const section = await service.resolveEgressSection(gateway.id);
    expect(section?.gatewayIp).toBe(
      [...engine.networks.values()][0].vpnContainerIp,
    );
  });

  it('leaves gateways alone while egress gateways are off and brings them back when turned on', async () => {
    const gateway = await createGateway();
    supervisor.onModuleDestroy();
    engine.networks.clear();
    engine.adapters.clear();
    engine.containers.get('gluetun')!.interfaces = [];
    egressEnabled = false;

    await build();
    await advance(60_000);

    expect(engine.networks.size).toBe(0);
    expect(engine.adapters.size).toBe(0);
    expect(engine.watchers.get('gluetun')?.size ?? 0).toBe(0);

    await setEgressEnabled(true);

    expect(engine.networks.size).toBe(1);
    expect(engine.adapters.get(gateway.id)).toMatchObject({
      vpnContainerId: 'aaa111',
    });

    await setEgressEnabled(false);
    engine.emit('gluetun', {
      type: 'container',
      action: 'start',
      containerId: 'aaa111',
      at: new Date().toISOString(),
    });
    await advance(60_000);
    expect(engine.adapterRuns).toHaveLength(2);
    expect(engine.watchers.get('gluetun')?.size).toBe(0);
  });

  it('lists gateways with their availability and device counts', async () => {
    const gateway = await createGateway();
    await addDevice('a', 'Shopping', gateway.id);
    availability = { available: false, reason: 'Agent missing.' };

    await expect(service.list()).resolves.toMatchObject({
      availability: { available: false, reason: 'Agent missing.' },
      gateways: [{ id: gateway.id, deviceCount: 1 }],
    });
  });

  it('renames a gateway and refuses a taken name', async () => {
    engine.addContainer('wireguard', 'bbb222');
    const gateway = await createGateway();
    await service.create({ name: 'Office', containerName: 'wireguard' });

    await expect(
      service.rename(gateway.id, ' Stockholm '),
    ).resolves.toMatchObject({
      name: 'Stockholm',
    });
    await expect(service.rename(gateway.id, 'Office')).rejects.toMatchObject({
      response: { code: 'conflict', fields: ['name'] },
    });
    await expect(service.findGateway('Stockholm')).resolves.toMatchObject({
      id: gateway.id,
    });
  });

  it('offers running containers that no gateway uses yet', async () => {
    engine.addContainer('wireguard', 'bbb222');
    await createGateway();
    await expect(service.listCandidates()).resolves.toEqual([
      {
        id: 'bbb222',
        name: 'wireguard',
        image: 'qmcgaw/gluetun',
        state: 'running',
      },
    ]);
  });
});
