import type { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { orchestratorMigrations } from '../../database/migrations';
import type {
  DockerEgressAdapterHealth,
  DockerEgressAdapterPort,
  DockerEgressAdapterRequest,
} from '../../docker/contracts/docker-egress-adapter.port';
import {
  EgressRouteConflictError,
  type DockerContainerInterface,
  type DockerContainerWatchEvent,
  type DockerEgressNetwork,
  type DockerEgressNetworksPort,
} from '../../docker/contracts/docker-egress-networks.port';
import type { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { EgressGateway } from '../persistence/egress-gateway.entity';
import { EgressGatewaysRepository } from '../persistence/egress-gateways.repository';
import type { EgressGatewayAvailabilityService } from './egress-gateway-availability.service';
import { EgressGatewayDevicesService } from './egress-gateway-devices.service';
import type { EgressGatewayEventsService } from './egress-gateway-events.service';
import {
  EGRESS_HEALTH_POLL_MS,
  EGRESS_RETRY_MAX_MS,
  EGRESS_STOP_WAIT_MS,
  EgressGatewaySupervisorService,
} from './egress-gateway-supervisor.service';
import { EgressGatewayAttachService } from './egress-gateway-attach.service';
import { EgressGatewaySweeperService } from './egress-gateway-sweeper.service';
import { EgressGatewaysService } from './egress-gateways.service';
import { cidrContains } from '../utils/egress-route-split';

const start = Date.parse('2026-12-13T10:00:00Z');

interface FakeContainer {
  id: string;
  running: boolean;
  interfaces: DockerContainerInterface[];
  /** OpenVPN's def1 routes: Docker refuses a new interface while it runs. */
  tunnelRoutes?: boolean;
  composeService?: string;
  /** `container:<id or name>` for a container that shares another's network. */
  networkMode?: string;
  /** Main-table route specs; the tunnel's def1 routes when `tunnelRoutes` is set. */
  routes?: string[];
}

const def1Routes = () => [
  '0.0.0.0/1 via 10.7.7.1 dev tun0',
  '128.0.0.0/1 via 10.7.7.1 dev tun0',
];

/** An engine with named containers, egress networks and one adapter per gateway. */
class FakeEngine {
  containers = new Map<string, FakeContainer>();
  networks = new Map<
    string,
    DockerEgressNetwork & { gatewayId: string; broken?: boolean }
  >();
  /** Stops, attaches, starts and restarts, in order. */
  lifecycle: string[] = [];
  /** Removals that fail, by network name. */
  failingNetworkRemovals = new Set<string>();
  /** Route helper runs, as `<command> <ROUTE_ADD count>/<ROUTE_DELETE count>`. */
  helperRuns: string[] = [];
  /** Route helpers a crash left, by gateway id. */
  staleHelpers = new Set<string>();
  /** route-apply runs that fail, counted from 1. */
  failingRouteApplies = new Set<number>();
  /** Every split (a route-apply that deletes routes) fails. */
  failSplits = false;
  private routeApplies = 0;

  routesOf(container: FakeContainer) {
    container.routes ??= container.tunnelRoutes ? def1Routes() : [];
    return container.routes;
  }

  /** Docker refuses while a route other than the default covers the subnet. */
  refuses(container: FakeContainer, networkName: string) {
    const network = this.networks.get(networkName);
    if (!container.running || !container.tunnelRoutes || !network) return false;
    return this.routesOf(container).some(
      (spec) =>
        !spec.includes('proto 211') &&
        cidrContains(spec.split(' ')[0], network.subnet),
    );
  }
  adapters = new Map<string, DockerEgressAdapterRequest>();
  /** Adapters that exited, with their exit code and output. */
  exitedAdapters = new Map<string, { code: number; output: string }>();
  adapterRuns: DockerEgressAdapterRequest[] = [];
  attachAttempts = 0;
  detached: Array<[string, string]> = [];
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

  nameOf(containerId: string) {
    return [...this.containers.entries()].find(
      ([, container]) => container.id === containerId,
    )?.[0];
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
      if (this.failingNetworkRemovals.has(name))
        throw new Error('network has active endpoints');
      for (const container of this.containers.values())
        container.interfaces = container.interfaces.filter(
          (item) => item.networkName !== name,
        );
      this.networks.delete(name);
    },
    attachContainer: async (containerId, networkName, ip) => {
      this.attachAttempts += 1;
      this.lifecycle.push(`attach ${containerId}`);
      const container = [...this.containers.values()].find(
        (item) => item.id === containerId,
      );
      if (!container || !this.networks.has(networkName))
        throw new Error('no such container or network');
      if (container.interfaces.some((item) => item.networkName === networkName))
        return container.interfaces;
      if (this.refuses(container, networkName))
        throw new EgressRouteConflictError(
          networkName,
          ip,
          '128.0.0.0/1 via 10.7.7.1',
        );
      container.interfaces.push({
        networkName,
        mac: `02:42:ac:1e:00:${containerId}`,
        ip,
      });
      return container.interfaces;
    },
    detachContainer: async (containerId, networkName) => {
      this.detached.push([containerId, networkName]);
      for (const container of this.containers.values())
        if (container.id === containerId)
          container.interfaces = container.interfaces.filter(
            (item) => item.networkName !== networkName,
          );
    },
    listEgressNetworks: async () =>
      [...this.networks.values()].map(({ name, gatewayId }) => ({
        name,
        gatewayId,
      })),
    egressNetworkProblem: async ({ networkName }) =>
      this.networks.get(networkName)?.broken
        ? `Network ${networkName} has no pinned IPv4 subnet.`
        : null,
    listNamespaceDependents: async (containerId, containerName) =>
      [...this.containers.entries()]
        .filter(
          ([, container]) =>
            container.networkMode === `container:${containerId}` ||
            container.networkMode === `container:${containerName}`,
        )
        .map(([name, container]) => ({
          id: container.id,
          name,
          running: container.running,
        })),
    stopContainer: async (containerId) => {
      this.lifecycle.push(`stop ${containerId}`);
      const name = this.nameOf(containerId);
      if (!name) return;
      this.containers.get(name)!.running = false;
      this.emit(name, {
        type: 'container',
        action: 'die',
        containerId,
        at: new Date().toISOString(),
      });
    },
    startContainer: async (containerId) => {
      this.lifecycle.push(`start ${containerId}`);
      const name = this.nameOf(containerId);
      if (!name) return;
      this.containers.get(name)!.running = true;
      this.emit(name, {
        type: 'container',
        action: 'start',
        containerId,
        at: new Date().toISOString(),
      });
    },
    restartContainer: async (containerId) => {
      this.lifecycle.push(`restart ${containerId}`);
    },
    getBridgeInterface: async () => null,
    findContainerByName: async (name) => {
      const container = this.containers.get(name);
      return container
        ? {
            id: container.id,
            name,
            image: 'qmcgaw/gluetun',
            state: container.running ? 'running' : 'exited',
            running: container.running,
            composeService: container.composeService ?? null,
            composeNetworks: [{ name: 'default', external: false }],
            networkNames: container.interfaces.map(
              ({ networkName }) => networkName,
            ),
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
    runRouteHelper: async ({ vpnContainerId, command, env = {} }) => {
      const container = [...this.containers.values()].find(
        (item) => item.id === vpnContainerId,
      );
      if (!container?.running) throw new Error('container is not running');
      const lines = (value = '') => value.split('\n').filter(Boolean);
      this.helperRuns.push(
        `${command} ${lines(env.ROUTE_ADD).length}/${lines(env.ROUTE_DELETE).length}`,
      );
      let routes = this.routesOf(container);
      if (command === 'route-apply') {
        this.routeApplies += 1;
        if (
          this.failingRouteApplies.has(this.routeApplies) ||
          (this.failSplits && lines(env.ROUTE_DELETE).length > 0)
        )
          throw new Error('The route helper failed: could not add route.');
        // Like `ip route add`: a taken destination is refused.
        for (const spec of lines(env.ROUTE_ADD)) {
          if (routes.some((item) => item.split(' ')[0] === spec.split(' ')[0]))
            throw new Error('The route helper failed: File exists.');
          routes = [...routes, spec];
        }
        const removed = new Set(lines(env.ROUTE_DELETE));
        routes = routes.filter((item) => !removed.has(item));
        container.routes = routes;
      }
      return JSON.stringify(
        routes.map((spec) => {
          const [dst, ...rest] = spec.split(' ');
          const route: Record<string, string> = { dst };
          for (let index = 0; index + 1 < rest.length; index += 2) {
            const key =
              rest[index] === 'via'
                ? 'gateway'
                : rest[index] === 'proto'
                  ? 'protocol'
                  : rest[index];
            route[key] = rest[index + 1];
          }
          return route;
        }),
      );
    },
    removeStaleRouteHelpers: async () => {
      const removed = [...this.staleHelpers];
      this.staleHelpers.clear();
      return removed;
    },
    adapterContainerName: (gatewayId) => `rebroid-egress-adapter-${gatewayId}`,
    ensureImage: async () => undefined,
    runAdapter: async (request) => {
      this.exitedAdapters.delete(request.gatewayId);
      this.adapters.set(request.gatewayId, request);
      this.adapterRuns.push(request);
      return { containerId: `adapter-${this.adapterRuns.length}` };
    },
    removeAdapter: async (gatewayId) => {
      this.adapters.delete(gatewayId);
      this.exitedAdapters.delete(gatewayId);
    },
    listAdapterGatewayIds: async () => [...this.adapters.keys()],
    readHealth: async (gatewayId) => {
      const request = this.adapters.get(gatewayId);
      const exited = this.exitedAdapters.get(gatewayId);
      if (request && exited)
        return {
          containerId: 'adapter',
          state: 'stopped',
          health: null,
          status: null,
          vpnContainerId: request.vpnContainerId,
          exit: exited,
        };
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
          exit: null,
        };
      }
      return {
        containerId: 'adapter',
        state: 'running',
        vpnContainerId: request.vpnContainerId,
        exit: null,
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
  let sweeper: EgressGatewaySweeperService;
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
  const routeChanged = jest.fn(async (_gatewayId: string) => {});

  const build = async () => {
    repository = new EgressGatewaysRepository(db.getRepository(EgressGateway));
    const devices = new EgressGatewayDevicesService();
    sweeper = new EgressGatewaySweeperService(
      repository,
      engine.networksPort,
      engine.adapterPort,
    );
    supervisor = new EgressGatewaySupervisorService(
      repository,
      engine.networksPort,
      engine.adapterPort,
      { containerReplaced } as unknown as EgressGatewayEventsService,
      features,
      new EgressGatewayAttachService(
        repository,
        engine.networksPort,
        engine.adapterPort,
      ),
      sweeper,
      devices,
    );
    service = new EgressGatewaysService(
      repository,
      supervisor,
      sweeper,
      {
        availability: async () => availability,
        availabilityForList: async () => availability,
      } as EgressGatewayAvailabilityService,
      devices,
      features,
      {
        getOrThrow: () => 'https://exit.example/json',
      } as unknown as ConfigService,
      engine.networksPort,
      engine.adapterPort,
      { readForPage: (read) => read() },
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
      routeChanged,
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
    routeChanged.mockReset().mockResolvedValue(undefined);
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
          signal: expect.any(AbortSignal),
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

  it('tells the devices when the name or state they show changes, and only then', async () => {
    const heard: string[] = [];
    routeChanged.mockImplementation(async (id) => {
      const gateway = (await service.describeGateways([id])).get(id);
      heard.push(`${gateway?.name} ${gateway?.state}`);
    });
    const { id } = await createGateway();
    await advance(EGRESS_HEALTH_POLL_MS);
    await advance(10 * EGRESS_HEALTH_POLL_MS);
    expect(heard).toEqual(['Sweden VPN connected']);

    await service.update(id, { name: 'Sweden VPN' });
    await service.update(id, { name: 'Stockholm' });
    emit('die', 'aaa111');
    await advance(0);
    expect(heard.slice(1)).toEqual([
      'Stockholm connected',
      'Stockholm container-stopped',
    ]);

    engine.addContainer('wireguard', 'bbb222');
    await service.update(id, { containerName: 'wireguard' });
    expect(heard.slice(3)).toEqual(['Stockholm reconnecting']);
  });

  it('reports a failure with what failed and when it retries when the adapter cannot be started', async () => {
    engine.adapterPort.runAdapter = async () => {
      throw new Error('(HTTP code 404) unexpected - pull access denied');
    };
    const gateway = await createGateway();
    expect(gateway).toMatchObject({
      state: 'failed',
      stateReason:
        'Could not start the egress adapter: pull access denied. Rebroid tries again in 5 seconds.',
      problem: null,
    });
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
    engine.containers.get('gluetun')!.interfaces = [];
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
      service.update(gateway.id, { name: ' Stockholm ' }),
    ).resolves.toMatchObject({
      name: 'Stockholm',
    });
    await expect(
      service.update(gateway.id, { name: 'Office' }),
    ).rejects.toMatchObject({
      response: { code: 'conflict', fields: ['name'] },
    });
    await expect(service.findGateway('Stockholm')).resolves.toMatchObject({
      id: gateway.id,
    });
  });

  const emit = (
    action: 'create' | 'start' | 'die' | 'destroy',
    containerId: string,
    name = 'gluetun',
  ) =>
    engine.emit(name, {
      type: 'container',
      action,
      containerId,
      at: new Date().toISOString(),
    });

  /** A Docker call that does not answer until released. */
  const hang = () => {
    let release!: () => void;
    const answered = new Promise<void>((resolve) => (release = resolve));
    return { answered, release };
  };

  describe('delete while Docker is slow or the gateway is failing', () => {
    it('answers while a bring-up waits on Docker, stops retrying and cleans up after Docker answers', async () => {
      const gateway = await createGateway();
      const attach = engine.networksPort.attachContainer;
      const stuck = hang();
      engine.networksPort.attachContainer = async (...args) => {
        await stuck.answered;
        return attach(...args);
      };
      // The VPN container restarts: the bring-up hangs in the attach.
      emit('start', 'aaa111');
      await advance(1_000);

      let deleted = false;
      const deleting = service.delete(gateway.id).then(() => (deleted = true));
      await advance(EGRESS_STOP_WAIT_MS);
      await deleting;

      expect(deleted).toBe(true);
      await expect(service.getGateway(gateway.id)).resolves.toBeNull();
      expect(engine.networks.size).toBe(0);
      expect(engine.adapters.size).toBe(0);

      const runs = engine.adapterRuns.length;
      stuck.release();
      await advance(10 * 60_000);
      expect(engine.adapterRuns).toHaveLength(runs);
      expect(engine.networks.size).toBe(0);
      expect(engine.adapters.size).toBe(0);
    });

    it('answers while Docker has not removed the network yet and finishes the removal later', async () => {
      const gateway = await createGateway();
      const remove = engine.networksPort.removeEgressNetwork;
      const stuck = hang();
      engine.networksPort.removeEgressNetwork = async (...args) => {
        await stuck.answered;
        return remove(...args);
      };

      const deleting = service.delete(gateway.id);
      await advance(10_000);
      await deleting;

      await expect(service.getGateway(gateway.id)).resolves.toBeNull();
      expect(engine.adapters.size).toBe(0);
      expect(engine.networks.size).toBe(1);
      stuck.release();
      await advance(0);
      expect(engine.networks.size).toBe(0);
    });

    it('deletes a gateway whose network and adapter are already gone', async () => {
      engine.containers.get('gluetun')!.tunnelRoutes = true;
      const gateway = await createGateway();
      engine.networks.clear();
      engine.adapters.clear();

      await service.delete(gateway.id);

      await expect(service.getGateway(gateway.id)).resolves.toBeNull();
    });

    it('removes networks and adapters of deleted gateways at startup', async () => {
      const gateway = await createGateway();
      supervisor.onModuleDestroy();
      await db.query('DELETE FROM egress_gateways WHERE id = ?', [gateway.id]);

      await build();
      await advance(0);

      expect(engine.networks.size).toBe(0);
      expect(engine.adapters.size).toBe(0);
    });
  });

  it('backs off a failing bring-up instead of retrying every 5 seconds', async () => {
    const attach = engine.networksPort.attachContainer;
    engine.networksPort.attachContainer = async (...args) => {
      await attach(...args).catch(() => undefined);
      throw new Error('(HTTP code 500) server error - network sandbox is gone');
    };
    const gateway = await createGateway();
    expect(gateway.state).toBe('failed');
    const attempts = engine.attachAttempts;

    await advance(60_000);

    // Retries after 5, 10, 20 and 40 seconds, not after every health poll.
    expect(engine.attachAttempts - attempts).toBeLessThanOrEqual(3);
    await expect(service.getGateway(gateway.id)).resolves.toMatchObject({
      state: 'failed',
      stateReason: expect.stringMatching(
        /^Could not attach gluetun to network rebroid-egress-\w+: network sandbox is gone\. Rebroid tries again in/,
      ),
    });
  });

  describe("a VPN tunnel whose routes cover the egress network's address", () => {
    beforeEach(() => {
      engine.containers.get('gluetun')!.tunnelRoutes = true;
      engine.containers.get('gluetun')!.composeService = 'vpn';
    });

    it('asks for setup with the network name instead of retrying blindly', async () => {
      const gateway = await createGateway();

      expect(gateway).toMatchObject({
        state: 'setup-required',
        problem: 'route-conflict',
        composeService: 'vpn',
        egressNetworkName: engine.networksPort.egressNetworkName(gateway.id),
        gatewayIp: expect.any(String),
      });
      expect(gateway.stateReason).toContain(gateway.egressNetworkName);
      expect(gateway.stateReason).toContain('128.0.0.0/1 via 10.7.7.1');
      expect(engine.adapterRuns).toHaveLength(0);

      const attempts = engine.attachAttempts;
      await advance(EGRESS_RETRY_MAX_MS - 1_000);
      expect(engine.attachAttempts).toBe(attempts);
    });

    it('starts the adapter when the compose file attaches the recreated container', async () => {
      const gateway = await createGateway();
      const network = engine.networks.get(gateway.egressNetworkName)!;

      engine.containers.delete('gluetun');
      emit('destroy', 'aaa111');
      engine.addContainer('gluetun', 'ddd444');
      const recreated = engine.containers.get('gluetun')!;
      recreated.tunnelRoutes = true;
      // Compose attached the external network without a fixed address.
      recreated.interfaces.push({
        networkName: network.name,
        mac: '02:42:ac:1e:00:44',
        ip: '172.30.1.130',
      });
      emit('create', 'ddd444');
      emit('start', 'ddd444');
      await advance(1_000);

      expect(engine.adapterRuns.at(-1)).toMatchObject({
        vpnContainerId: 'ddd444',
        egressMac: '02:42:ac:1e:00:44',
      });
      await advance(EGRESS_HEALTH_POLL_MS);
      await expect(service.getGateway(gateway.id)).resolves.toMatchObject({
        state: 'connected',
        stateReason: null,
        problem: null,
        gatewayIp: '172.30.1.130',
      });
      await expect(
        service.resolveEgressSection(gateway.id),
      ).resolves.toMatchObject({ gatewayIp: '172.30.1.130' });
      expect(reapply).toHaveBeenCalledWith(gateway.id);
    });

    it('attaches the network while the container is stopped, so it works after a restart', async () => {
      const gateway = await createGateway();
      const container = engine.containers.get('gluetun')!;

      container.running = false;
      emit('die', 'aaa111');
      await advance(1_000);
      await expect(service.getGateway(gateway.id)).resolves.toMatchObject({
        state: 'container-stopped',
        stateReason: expect.stringContaining('Start it'),
      });
      container.running = true;
      emit('start', 'aaa111');
      await advance(1_000);

      expect(engine.adapterRuns.at(-1)).toMatchObject({
        vpnContainerId: 'aaa111',
      });
    });
  });

  it('says why the adapter stopped and starts it again with backoff, not every poll', async () => {
    const gateway = await createGateway();
    engine.exitedAdapters.set(gateway.id, {
      code: 2,
      output: 'egress-adapter: EGRESS_MAC must be a MAC address',
    });
    // The adapter keeps exiting right after each start.
    const run = engine.adapterPort.runAdapter;
    engine.adapterPort.runAdapter = async (request) => {
      const result = await run(request);
      engine.exitedAdapters.set(request.gatewayId, {
        code: 2,
        output: 'egress-adapter: EGRESS_MAC must be a MAC address',
      });
      return result;
    };
    const runs = engine.adapterRuns.length;

    await advance(EGRESS_HEALTH_POLL_MS);
    await expect(service.getGateway(gateway.id)).resolves.toMatchObject({
      state: 'failed',
      stateReason:
        'The egress adapter stopped (exit code 2): egress-adapter: EGRESS_MAC must be a MAC address Rebroid starts it again in 5 seconds.',
    });
    await advance(60_000);
    expect(engine.adapterRuns.length - runs).toBeLessThanOrEqual(4);
  });

  it('refuses an exit IP test with the reason the gateway is not up', async () => {
    engine.containers.get('gluetun')!.tunnelRoutes = true;
    const gateway = await createGateway();

    const refusal = await service
      .testConnection(gateway.id)
      .catch((error: { getResponse(): unknown }) => error.getResponse());

    expect(refusal).toMatchObject({
      code: 'unavailable',
      message: expect.stringMatching(
        /^Sweden VPN cannot be tested yet\. Docker cannot attach/,
      ),
    });
    expect(engine.exitIpTests).toEqual([]);
  });

  describe('moving a gateway to another container', () => {
    it('detaches the previous container and serves the same address from the new one', async () => {
      engine.addContainer('wireguard', 'bbb222');
      const gateway = await createGateway();
      const before = await service.resolveEgressSection(gateway.id);

      const moved = await service.update(gateway.id, {
        containerName: 'wireguard',
      });

      expect(moved).toMatchObject({
        containerName: 'wireguard',
        containerId: 'bbb222',
      });
      expect(engine.detached).toEqual([['aaa111', gateway.egressNetworkName]]);
      expect(engine.adapterRuns.at(-1)).toMatchObject({
        vpnContainerId: 'bbb222',
      });
      await expect(service.resolveEgressSection(gateway.id)).resolves.toEqual(
        before,
      );
      expect(containerReplaced).not.toHaveBeenCalled();
      expect(engine.watchers.get('gluetun')?.size).toBe(0);
      expect(engine.watchers.get('wireguard')?.size).toBe(1);
      await expect(service.listCandidates()).resolves.toEqual([
        expect.objectContaining({ name: 'gluetun' }),
      ]);
    });

    it('refuses a container another gateway uses or that is not running', async () => {
      engine.addContainer('wireguard', 'bbb222');
      engine.addContainer('stopped', 'ccc333');
      engine.containers.get('stopped')!.running = false;
      const gateway = await createGateway();
      await service.create({ name: 'Office', containerName: 'wireguard' });

      await expect(
        service.update(gateway.id, { containerName: 'wireguard' }),
      ).rejects.toMatchObject({
        response: { code: 'conflict', fields: ['containerName'] },
      });
      await expect(
        service.update(gateway.id, { containerName: 'stopped' }),
      ).rejects.toMatchObject({
        response: { code: 'validation', fields: ['containerName'] },
      });
      await expect(service.getGateway(gateway.id)).resolves.toMatchObject({
        containerName: 'gluetun',
      });
      expect(engine.detached).toEqual([]);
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

  describe('attaching a VPN container whose tunnel refuses the network', () => {
    const addDependent = (name: string, id: string, running = true) => {
      engine.addContainer(name, id);
      const dependent = engine.containers.get(name)!;
      dependent.networkMode =
        id === 'eee555' ? 'container:gluetun' : 'container:aaa111';
      dependent.running = running;
      dependent.interfaces = [];
    };
    const stops = () =>
      engine.lifecycle.filter((call) => call.startsWith('stop'));

    beforeEach(() => {
      engine.containers.get('gluetun')!.tunnelRoutes = true;
      addDependent('transmission', 'ttt111');
      addDependent('sonarr', 'sss222');
      addDependent('radarr', 'eee555');
      addDependent('stopped-helper', 'hhh333', false);
    });

    it('lists every container sharing the network and attaches without restarting anything', async () => {
      const gateway = await createGateway();
      expect(gateway.state).toBe('setup-required');

      await expect(service.getAttachPlan(gateway.id)).resolves.toEqual({
        containerName: 'gluetun',
        containerFound: true,
        containerRunning: true,
        attached: false,
        routeConflict: true,
        dependents: expect.arrayContaining([
          { id: 'ttt111', name: 'transmission', running: true },
          { id: 'sss222', name: 'sonarr', running: true },
          { id: 'eee555', name: 'radarr', running: true },
          { id: 'hhh333', name: 'stopped-helper', running: false },
        ]),
        egressNetworkName: gateway.egressNetworkName,
        networkProblem: null,
      });
      engine.lifecycle = [];

      const result = await service.attach(gateway.id, { keepAttached: true });

      expect(result).toMatchObject({
        method: 'route-split',
        restarted: [],
        gateway: { keepAttached: true },
      });
      expect(stops()).toEqual([]);
      expect(
        engine.lifecycle.filter((call) => call.startsWith('restart')),
      ).toEqual([]);
      // Read, split the /1 around the /24 (23 in, 1 out), read, restore (1 in, 23 out).
      expect(engine.helperRuns).toEqual([
        'routes 0/0',
        'route-apply 23/1',
        'routes 0/0',
        'route-apply 1/23',
      ]);
      expect(engine.containers.get('gluetun')!.routes).toEqual([
        '0.0.0.0/1 via 10.7.7.1 dev tun0',
        '128.0.0.0/1 via 10.7.7.1 dev tun0',
      ]);
      expect(engine.adapterRuns.at(-1)).toMatchObject({
        vpnContainerId: 'aaa111',
      });
      await advance(EGRESS_HEALTH_POLL_MS);
      await expect(service.getGateway(gateway.id)).resolves.toMatchObject({
        state: 'connected',
        problem: null,
      });
      // Attached: a second attach changes nothing.
      engine.helperRuns = [];
      await expect(service.attach(gateway.id, {})).resolves.toMatchObject({
        method: 'none',
      });
      expect(engine.helperRuns).toEqual([]);
    });

    it('offers a restart when the attach without one does not work, and restarts every dependent', async () => {
      const gateway = await createGateway();
      engine.failingRouteApplies.add(1);

      await expect(service.attach(gateway.id, {})).rejects.toMatchObject({
        response: {
          code: 'conflict',
          restartAvailable: true,
          message: expect.stringMatching(
            /^Rebroid could not attach gluetun without a restart: .*Its tunnel routes are as they were\./,
          ),
        },
      });
      expect(engine.containers.get('gluetun')!.routes).toEqual(def1Routes());
      expect(stops()).toEqual([]);
      engine.lifecycle = [];

      const result = await service.attach(gateway.id, { restart: true });

      expect(engine.lifecycle).toEqual([
        'stop aaa111',
        'attach aaa111',
        'start aaa111',
        'restart ttt111',
        'restart sss222',
        'restart eee555',
        // The bring-up after finds it attached.
        'attach aaa111',
      ]);
      expect(result).toMatchObject({
        method: 'restart',
        restarted: ['transmission', 'sonarr', 'radarr'],
        notRestarted: [],
      });
    });

    it('answers with safe messages and keeps Docker and helper errors in the log', async () => {
      const gateway = await createGateway();
      engine.failSplits = true;
      const refusal = await service
        .attach(gateway.id, {})
        .catch((error: { getResponse(): unknown }) => error.getResponse());
      expect(refusal).toMatchObject({ code: 'conflict' });
      expect(JSON.stringify(refusal)).not.toContain('could not add route');

      engine.failSplits = false;
      engine.networksPort.listNamespaceDependents = async () => {
        throw new Error('(HTTP code 500) server error - secret socket path');
      };
      const failure = await service
        .attach(gateway.id, { restart: true })
        .catch((error: { getResponse(): unknown }) => error.getResponse());
      expect(failure).toMatchObject({ code: 'unavailable', retryable: true });
      expect(JSON.stringify(failure)).not.toContain('secret socket path');
    });

    it('says a timed-out attach keeps going and is not safe to repeat yet', async () => {
      const gateway = await createGateway();
      const stuck = hang();
      engine.networksPort.stopContainer = async () => {
        await stuck.answered;
      };

      const attaching = service
        .attach(gateway.id, { restart: true })
        .catch((error: { getResponse(): unknown }) => error.getResponse());
      await advance(90_000);

      await expect(attaching).resolves.toMatchObject({
        code: 'unavailable',
        retryable: false,
        inProgress: true,
      });
      stuck.release();
      await advance(0);
    });

    it('reports the dependents it could not restart and still restarts the others', async () => {
      const restart = engine.networksPort.restartContainer;
      engine.networksPort.restartContainer = async (id, timeout) => {
        if (id === 'sss222') throw new Error('container is paused');
        await restart(id, timeout);
      };
      const gateway = await createGateway();

      const result = await service.attach(gateway.id, { restart: true });

      expect(result.restarted).toEqual(['transmission', 'radarr']);
      expect(result.notRestarted).toEqual([
        {
          name: 'sonarr',
          reason: 'Docker could not restart it; the orchestrator log says why.',
        },
      ]);
    });

    it('starts the VPN container again after a restart attach and says so when it cannot', async () => {
      const gateway = await createGateway();
      const start = engine.networksPort.startContainer;
      let starts = 0;
      engine.networksPort.startContainer = async (id) => {
        starts += 1;
        if (starts === 1)
          throw new Error('(HTTP code 500) server error - device busy');
        await start(id);
      };

      const attaching = service.attach(gateway.id, { restart: true });
      await advance(2_000);
      await attaching;

      expect(starts).toBe(2);
      expect(engine.containers.get('gluetun')!.running).toBe(true);

      engine.networksPort.startContainer = async () => {
        throw new Error('(HTTP code 500) server error - /dev/net/tun missing');
      };
      engine.containers.get('gluetun')!.interfaces.pop();
      engine.containers.get('gluetun')!.running = true;
      const failing = service
        .attach(gateway.id, { restart: true })
        .catch((error: { getResponse(): unknown }) => error.getResponse());
      await advance(2_000);
      const body = await failing;
      expect(body).toMatchObject({
        code: 'unavailable',
        retryable: false,
        message: expect.stringMatching(
          /could not start gluetun again\. gluetun is stopped: start it yourself\.$/,
        ),
      });
      expect(JSON.stringify(body)).not.toContain('/dev/net/tun');
    });

    it('keeps the gateway failed when the tunnel routes cannot be put back, until the container restarts', async () => {
      const gateway = await createGateway();
      // The split works; both tries to put the routes back fail.
      engine.failingRouteApplies.add(2);
      engine.failingRouteApplies.add(3);

      await expect(service.attach(gateway.id, {})).rejects.toMatchObject({
        response: {
          code: 'unavailable',
          message: expect.stringMatching(
            /^Rebroid could not put back the tunnel's route 128\.0\.0\.0\/1 in gluetun.*Restart gluetun/,
          ),
        },
      });
      await advance(EGRESS_HEALTH_POLL_MS);
      await expect(service.getGateway(gateway.id)).resolves.toMatchObject({
        state: 'failed',
        problem: 'routes-not-restored',
      });
      expect(stops()).toEqual([]);

      // The admin restarts it: the VPN puts its own routes back.
      const container = engine.containers.get('gluetun')!;
      container.routes = def1Routes();
      container.running = false;
      emit('die', 'aaa111');
      container.running = true;
      emit('start', 'aaa111');
      await advance(1_000);
      // The network was attached before the restore failed, so it comes up.
      await advance(EGRESS_HEALTH_POLL_MS);
      await expect(service.getGateway(gateway.id)).resolves.toMatchObject({
        state: 'connected',
        problem: null,
      });
    });

    it('clears a failed route restore once an attach with a restart gave the container fresh routes', async () => {
      const gateway = await createGateway();
      const attach = engine.networksPort.attachContainer;
      let refusals = 1;
      // Docker still refuses after the split, and both restores fail.
      engine.networksPort.attachContainer = async (...args) => {
        if (engine.containers.get('gluetun')!.running && refusals-- > 0)
          throw new Error('(HTTP code 500) server error - still conflicts');
        return attach(...args);
      };
      engine.failingRouteApplies.add(2);
      engine.failingRouteApplies.add(3);
      await expect(service.attach(gateway.id, {})).rejects.toMatchObject({
        response: { code: 'unavailable' },
      });
      await expect(service.getGateway(gateway.id)).resolves.toMatchObject({
        problem: 'routes-not-restored',
      });

      await service.attach(gateway.id, { restart: true });
      await advance(EGRESS_HEALTH_POLL_MS);

      await expect(service.getGateway(gateway.id)).resolves.toMatchObject({
        state: 'connected',
        problem: null,
      });
    });

    it('re-attaches a recreated container itself, without a restart, when the gateway keeps it attached', async () => {
      const gateway = await createGateway();
      await service.attach(gateway.id, { keepAttached: true });
      engine.lifecycle = [];

      engine.containers.delete('gluetun');
      emit('destroy', 'aaa111');
      engine.addContainer('gluetun', 'ddd444');
      engine.containers.get('gluetun')!.tunnelRoutes = true;
      emit('create', 'ddd444');
      emit('start', 'ddd444');
      await advance(1_000);

      expect(stops()).toEqual([]);
      expect(engine.containers.get('gluetun')!.interfaces).toContainEqual(
        expect.objectContaining({ networkName: gateway.egressNetworkName }),
      );
      expect(engine.adapterRuns.at(-1)).toMatchObject({
        vpnContainerId: 'ddd444',
      });
    });

    it('falls back to a restart for a recreated container when the route split does not work', async () => {
      const gateway = await createGateway();
      await service.update(gateway.id, { keepAttached: true });
      await advance(EGRESS_HEALTH_POLL_MS);

      engine.containers.delete('gluetun');
      emit('destroy', 'aaa111');
      engine.addContainer('gluetun', 'ddd444');
      engine.containers.get('gluetun')!.tunnelRoutes = true;
      for (const name of ['transmission', 'sonarr'])
        engine.containers.get(name)!.networkMode = 'container:ddd444';
      engine.failSplits = true;
      engine.lifecycle = [];
      emit('create', 'ddd444');
      emit('start', 'ddd444');
      await advance(1_000);

      expect(engine.lifecycle.slice(0, 7)).toEqual([
        'attach ddd444',
        'stop ddd444',
        'attach ddd444',
        'start ddd444',
        'restart ttt111',
        'restart sss222',
        'restart eee555',
      ]);
      expect(engine.adapterRuns.at(-1)).toMatchObject({
        vpnContainerId: 'ddd444',
      });
    });

    it('stops re-attaching automatically after repeated failures and says what to do', async () => {
      const gateway = await createGateway();
      await service.update(gateway.id, { keepAttached: true });
      await advance(EGRESS_HEALTH_POLL_MS);

      engine.containers.delete('gluetun');
      emit('destroy', 'aaa111');
      engine.addContainer('gluetun', 'ddd444');
      engine.containers.get('gluetun')!.tunnelRoutes = true;
      const attach = engine.networksPort.attachContainer;
      // Refused while running, and a stopped attach fails too.
      engine.networksPort.attachContainer = async (id, network, ip) => {
        if (engine.containers.get('gluetun')!.running)
          throw new EgressRouteConflictError(network, ip, null);
        await attach(id, network, ip).catch(() => undefined);
        throw new Error(
          '(HTTP code 500) server error - address already in use',
        );
      };
      emit('create', 'ddd444');
      emit('start', 'ddd444');
      engine.lifecycle = [];
      await advance(10 * 60_000);

      expect(stops()).toHaveLength(3);
      expect(engine.containers.get('gluetun')!.running).toBe(true);
      expect(engine.containers.get('gluetun')!.routes).toEqual(def1Routes());
      await expect(service.getGateway(gateway.id)).resolves.toMatchObject({
        state: 'failed',
        problem: 'route-conflict',
        stateReason: expect.stringMatching(
          /^Rebroid stopped re-attaching gluetun automatically after 3 failed attempts: .*Use Attach for me/,
        ),
      });
    });

    it('turning Keep attached on attaches nothing now, and an ordinary reconcile never re-attaches', async () => {
      const gateway = await createGateway();
      engine.failSplits = true;

      await expect(
        service.update(gateway.id, { keepAttached: true }),
      ).resolves.toMatchObject({
        keepAttached: true,
        state: 'setup-required',
      });
      // Full reconciles and resyncs, but no recreate or restart.
      engine.emit('gluetun', { type: 'resync', at: new Date().toISOString() });
      await advance(10 * 60_000);

      expect(stops()).toEqual([]);
      expect(engine.helperRuns).toEqual([]);
      await expect(service.getGateway(gateway.id)).resolves.toMatchObject({
        state: 'setup-required',
        problem: 'route-conflict',
      });
    });

    it('does not restart the container after a declined restart, even with Keep attached on', async () => {
      const gateway = await createGateway();
      await service.update(gateway.id, { keepAttached: true });
      engine.failSplits = true;

      await expect(service.attach(gateway.id, {})).rejects.toMatchObject({
        response: { code: 'conflict', restartAvailable: true },
      });
      await advance(10 * 60_000);

      expect(stops()).toEqual([]);
    });

    it('stores Keep attached only once the attach worked', async () => {
      const gateway = await createGateway();
      engine.failSplits = true;

      await expect(
        service.attach(gateway.id, { keepAttached: true }),
      ).rejects.toMatchObject({ response: { code: 'conflict' } });
      await expect(service.getGateway(gateway.id)).resolves.toMatchObject({
        keepAttached: false,
      });

      engine.failSplits = false;
      await expect(
        service.attach(gateway.id, { keepAttached: true }),
      ).resolves.toMatchObject({ gateway: { keepAttached: true } });
    });

    it('re-attaches a container recreated while Rebroid was not running', async () => {
      const gateway = await createGateway();
      await service.update(gateway.id, { keepAttached: true });
      supervisor.onModuleDestroy();
      engine.containers.delete('gluetun');
      engine.addContainer('gluetun', 'ddd444');
      engine.containers.get('gluetun')!.tunnelRoutes = true;

      await build();
      await advance(1_000);

      expect(stops()).toEqual([]);
      expect(engine.containers.get('gluetun')!.interfaces).toContainEqual(
        expect.objectContaining({ networkName: gateway.egressNetworkName }),
      );
      expect(engine.adapterRuns.at(-1)).toMatchObject({
        vpnContainerId: 'ddd444',
      });
    });

    it('never touches the container on its own while Keep attached is off', async () => {
      await createGateway();
      engine.containers.delete('gluetun');
      emit('destroy', 'aaa111');
      engine.addContainer('gluetun', 'ddd444');
      engine.containers.get('gluetun')!.tunnelRoutes = true;
      emit('create', 'ddd444');
      emit('start', 'ddd444');
      await advance(10 * 60_000);

      expect(stops()).toEqual([]);
      expect(engine.helperRuns).toEqual([]);
    });

    it('rebuilds: recreates a broken network and re-attaches without a restart', async () => {
      const gateway = await createGateway();
      await service.attach(gateway.id, {});
      engine.networks.get(gateway.egressNetworkName)!.broken = true;
      const runs = engine.adapterRuns.length;
      engine.lifecycle = [];

      const result = await service.rebuild(gateway.id, {});

      expect(result.method).toBe('route-split');
      expect(
        engine.networks.get(gateway.egressNetworkName)!.broken,
      ).toBeFalsy();
      expect(stops()).toEqual([]);
      expect(engine.adapterRuns.length).toBeGreaterThan(runs);
      expect(reapply).toHaveBeenCalledWith(gateway.id);
    });

    it('rebuilds with a restart only when allowed', async () => {
      const gateway = await createGateway();
      engine.failSplits = true;

      await expect(service.rebuild(gateway.id, {})).rejects.toMatchObject({
        response: { code: 'conflict', restartRequired: true },
      });
      expect(stops()).toEqual([]);

      const result = await service.rebuild(gateway.id, { allowRestart: true });
      expect(result).toMatchObject({
        method: 'restart',
        restarted: ['transmission', 'sonarr', 'radarr'],
      });
    });
  });

  it('reports a slow rebuild by how long the rebuild itself has waited', async () => {
    // The adapter has not passed a health check yet: the gateway is reconnecting.
    engine.adapterHealth = () => ({ health: 'starting', status: null });
    const gateway = await createGateway();
    await advance(20_000);
    const remove = engine.adapterPort.removeAdapter;
    const stuck = hang();
    engine.adapterPort.removeAdapter = async (gatewayId) => {
      await stuck.answered;
      return remove(gatewayId);
    };

    const rebuilding = service.rebuild(gateway.id, {});
    await advance(10_000);
    await expect(service.getGateway(gateway.id)).resolves.toMatchObject({
      state: 'reconnecting',
      stateReason: 'Rebuilding: removing the egress adapter.',
    });
    await advance(25_000);
    await expect(service.getGateway(gateway.id)).resolves.toMatchObject({
      stateReason: expect.stringMatching(/no answer after 3\d s/),
    });

    stuck.release();
    await rebuilding;
  });

  it('rebuilds a healthy gateway without restarting its container', async () => {
    const gateway = await createGateway();
    engine.lifecycle = [];
    const runs = engine.adapterRuns.length;

    await service.rebuild(gateway.id, {});

    expect(engine.lifecycle).toEqual(['attach aaa111']);
    expect(engine.adapterRuns.length).toBe(runs + 1);
  });

  describe('stale egress networks', () => {
    it("removes networks of deleted gateways and a gateway's old network, isolating failures", async () => {
      const gateway = await createGateway();
      const ownNetwork = gateway.egressNetworkName;
      for (const [name, gatewayId] of [
        ['rebroid-egress-gone1', 'gone-1'],
        ['rebroid-egress-gone2', 'gone-2'],
        ['rebroid-egress-old', gateway.id],
      ])
        engine.networks.set(name, {
          ...engine.networks.get(ownNetwork)!,
          name,
          gatewayId,
        });
      engine.failingNetworkRemovals.add('rebroid-egress-gone1');

      await sweeper.sweep();

      expect([...engine.networks.keys()].sort()).toEqual(
        [ownNetwork, 'rebroid-egress-gone1'].sort(),
      );
    });

    it('removes leftovers after a delete', async () => {
      const gateway = await createGateway();
      engine.networks.set('rebroid-egress-gone', {
        ...engine.networks.get(gateway.egressNetworkName)!,
        name: 'rebroid-egress-gone',
        gatewayId: 'gone',
      });
      const other = await service
        .create({ name: 'Office', containerName: 'gluetun-2' })
        .catch(() => null);
      void other;

      await service.delete(gateway.id);
      await advance(0);

      expect(engine.networks.size).toBe(0);
    });

    it('removes route helpers an interrupted attach left', async () => {
      engine.staleHelpers.add('crashed');
      await sweeper.sweep();
      expect(engine.staleHelpers.size).toBe(0);
    });

    it('keeps the network of a gateway created while a sweep runs', async () => {
      const list = engine.networksPort.listEgressNetworks;
      const stuck = hang();
      engine.networksPort.listEgressNetworks = async () => {
        await stuck.answered;
        return list();
      };
      // The sweep lists the gateways before the new one is stored...
      const sweeping = sweeper.sweep();
      await advance(0);
      const gateway = await createGateway();
      const network = engine.networks.get(gateway.egressNetworkName)!;
      // ...and the networks after its network was created.
      stuck.release();
      await sweeping;

      expect(engine.networks.get(gateway.egressNetworkName)).toBe(network);
    });

    it('keeps the network of a gateway that is being created', async () => {
      const release = sweeper.hold('creating');
      engine.networks.set('rebroid-egress-creating', {
        id: 'net-x',
        name: 'rebroid-egress-creating',
        subnet: '172.30.9.0/24',
        hostIp: '172.30.9.1',
        vpnContainerIp: '172.30.9.2',
        bridgeInterface: 'rbeg9',
        gatewayId: 'creating',
      });

      await sweeper.sweep();
      expect(engine.networks.has('rebroid-egress-creating')).toBe(true);

      release();
      await sweeper.sweep();
      expect(engine.networks.has('rebroid-egress-creating')).toBe(false);
    });
  });
});
