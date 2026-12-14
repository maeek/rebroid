import { Injectable, Logger } from '@nestjs/common';
import type Dockerode from 'dockerode';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { dockerResource } from '../../engine/utils/docker-mutation-queue';
import { DockerNetworkRuntimeService } from '../../networks/services/docker-network-runtime.service';
import { createPinnedNetwork } from '../../networks/utils/create-pinned-network';
import { pinnedSubnetPlan } from '../../networks/utils/pinned-subnet';
import { getErrorMessage } from '../../../common/error-message';
import {
  EgressRouteConflictError,
  type DockerContainerInterface,
  type DockerComposeNetwork,
  type DockerContainerWatchEvent,
  type DockerEgressCandidateContainer,
  type DockerEgressNetworkSummary,
  type DockerNamespaceDependent,
  type DockerEgressNetwork,
  type DockerEgressNetworkRequest,
  type DockerEgressNetworksPort,
  type DockerEgressSourceContainer,
} from '../../contracts/docker-egress-networks.port';
import {
  engineFlavorFromVersion,
  resolveBridgeInterface,
  type BridgeNetworkInspect,
  type DockerEngineFlavor,
} from '../utils/bridge-interface';
import { DockerContainerEventWatch } from '../utils/docker-container-event-watch';
import {
  egressGatewayIdLabel,
  egressNetworkNameFor,
  isRebroidServiceImage,
  managedLabel,
  resourcePrefixLabel,
  componentLabel,
} from '../utils/egress-resources';

const egressNetworkComponent = 'egress-network';
const composeServiceLabel = 'com.docker.compose.service';
const composeProjectLabel = 'com.docker.compose.project';
const bridgeNameOption = 'com.docker.network.bridge.name';

/** The container's networks as its compose file names them; egress networks left out. */
const composeNetworksOf = (
  container: Dockerode.ContainerInfo,
  egressPrefix: string,
): DockerComposeNetwork[] => {
  const project = container.Labels?.[composeProjectLabel];
  return Object.keys(container.NetworkSettings?.Networks ?? {})
    .filter((name) => !name.startsWith(egressPrefix))
    .map((name) =>
      project && name.startsWith(`${project}_`)
        ? { name: name.slice(project.length + 1), external: false }
        : { name, external: true },
    );
};

/**
 * The route Docker named when it refused an address because a route in the
 * container's namespace covers it: `128.0.0.0/1 via 10.7.7.1`, or null when
 * the route is unreadable. Undefined for any other error.
 */
const conflictingRoute = (error: unknown) => {
  const message = getErrorMessage(error);
  if (!/conflicts with existing route/i.test(message)) return undefined;
  const destination = /Dst:\s*([0-9a-f.:/]+)/i.exec(message)?.[1];
  const via = /Gw:\s*([0-9a-f.:]+)/i.exec(message)?.[1];
  if (!destination) return null;
  return via ? `${destination} via ${via}` : destination;
};
const maxRouteTableSlot = 999;

/** A container's Docker-managed interfaces; none for host or shared network modes. */
const containerInterfaces = (inspect: Dockerode.ContainerInspectInfo) =>
  Object.entries(inspect.NetworkSettings?.Networks ?? {}).flatMap(
    ([networkName, endpoint]): DockerContainerInterface[] =>
      endpoint?.MacAddress
        ? [
            {
              networkName,
              mac: endpoint.MacAddress.toLowerCase(),
              ip: endpoint.IPAddress || null,
            },
          ]
        : [],
  );

@Injectable()
export class DockerEgressNetworksService implements DockerEgressNetworksPort {
  private readonly logger = new Logger(DockerEgressNetworksService.name);
  private flavor?: Promise<DockerEngineFlavor>;

  constructor(
    private readonly engine: DockerEngineService,
    private readonly networks: DockerNetworkRuntimeService,
  ) {}

  egressNetworkName(gatewayId: string) {
    return egressNetworkNameFor(this.engine.resourcePrefix, gatewayId);
  }

  /**
   * Host bridge names fit Linux's 15 characters only without the resource
   * prefix, so two Rebroid stacks on one host would clash here, as they would
   * over the firewall agent's route tables. Running two stacks on one host is
   * unsupported.
   */
  egressBridgeName(routeTableSlot: number) {
    if (
      !Number.isInteger(routeTableSlot) ||
      routeTableSlot < 0 ||
      routeTableSlot > maxRouteTableSlot
    ) {
      throw new Error(`Route table slot ${routeTableSlot} is out of range.`);
    }
    return `rbeg${routeTableSlot}`;
  }

  async createEgressNetwork(request: DockerEgressNetworkRequest) {
    const existing = await this.inspectOwnedNetwork(
      request.networkName,
      request.gatewayId,
    );
    if (existing) return this.describe(existing);
    let network: Dockerode.Network;
    try {
      network = await createPinnedNetwork(
        this.engine,
        {
          Name: request.networkName,
          Driver: 'bridge',
          Internal: false,
          Options: { [bridgeNameOption]: request.bridgeName },
          Labels: this.labels(request.gatewayId),
        },
        { fixedAddressFor: 'the VPN container' },
      );
    } catch (error) {
      if (!this.engine.isResourceAlreadyExists(error)) throw error;
      const concurrent = await this.inspectOwnedNetwork(
        request.networkName,
        request.gatewayId,
      );
      if (!concurrent) throw error;
      return this.describe(concurrent);
    }
    const created = await this.engine.read(
      () => network.inspect() as Promise<Dockerode.NetworkInspectInfo>,
      `Inspect egress network ${request.networkName}`,
    );
    return this.describe(created);
  }

  async inspectEgressNetwork(networkName: string) {
    const inspect = await this.inspectNetworkIfPresent(networkName);
    return inspect ? this.describe(inspect) : null;
  }

  async removeEgressNetwork(networkName: string, gatewayId: string) {
    const inspect = await this.inspectOwnedNetwork(networkName, gatewayId);
    if (!inspect) return;
    await Promise.all(
      Object.keys(inspect.Containers ?? {}).map((containerId) =>
        this.networks.disconnectContainerFromNetwork(containerId, inspect.Id),
      ),
    );
    try {
      await this.engine.mutate(
        () => this.engine.docker.getNetwork(inspect.Id).remove(),
        `Remove egress network ${networkName}`,
        {
          resources: [
            dockerResource.network(networkName),
            dockerResource.network(inspect.Id),
          ],
        },
      );
    } catch (error) {
      if (!this.engine.isDockerNotFound(error)) throw error;
    }
  }

  async attachContainer(
    containerId: string,
    networkName: string,
    ipv4: string,
  ) {
    const inspect = await this.inspectContainer(containerId);
    const endpoint = inspect.NetworkSettings?.Networks?.[networkName];
    if (endpoint) {
      // Attached already, by Rebroid or by the container's compose file: keep
      // it whatever its address. Re-attaching a running VPN container would
      // fail on its tunnel routes.
      if (!endpoint.NetworkID) return containerInterfaces(inspect);
      const network = await this.inspectNetworkIfPresent(networkName);
      if (endpoint.NetworkID === network?.Id)
        return containerInterfaces(inspect);
      // An endpoint left from a removed network of the same name.
      await this.networks.disconnectContainerFromNetwork(
        containerId,
        networkName,
      );
    }
    try {
      await this.engine.mutate(
        () =>
          this.engine.docker.getNetwork(networkName).connect({
            Container: containerId,
            EndpointConfig: { IPAMConfig: { IPv4Address: ipv4 } },
          }),
        `Attach container ${containerId} to egress network ${networkName}`,
        {
          resources: [
            dockerResource.network(networkName),
            dockerResource.container(containerId),
          ],
        },
      );
    } catch (error) {
      const route = conflictingRoute(error);
      if (route !== undefined)
        throw new EgressRouteConflictError(networkName, ipv4, route, {
          cause: error,
        });
      // A lost response may still have attached the container.
      if (
        !this.engine.isTransientDockerTransportError(error) &&
        !this.engine.isContainerAlreadyConnectedToNetwork(error) &&
        !this.engine.isDockerConflict(error)
      ) {
        throw error;
      }
      const current = await this.inspectContainer(containerId);
      if (!current.NetworkSettings?.Networks?.[networkName]) throw error;
      return containerInterfaces(current);
    }
    return containerInterfaces(await this.inspectContainer(containerId));
  }

  async listEgressNetworks() {
    const networks = await this.engine.read(
      () =>
        this.engine.docker.listNetworks({
          filters: {
            label: [
              `${managedLabel}=true`,
              `${componentLabel}=${egressNetworkComponent}`,
              `${resourcePrefixLabel}=${this.engine.resourcePrefix}`,
            ],
          },
        }),
      'List egress networks',
    );
    return networks.flatMap((network): DockerEgressNetworkSummary[] => {
      const labels = network.Labels ?? {};
      const gatewayId = labels[egressGatewayIdLabel];
      // Checked again: never touch a network this stack did not label as its own.
      if (
        !gatewayId ||
        labels[managedLabel] !== 'true' ||
        labels[componentLabel] !== egressNetworkComponent ||
        labels[resourcePrefixLabel] !== this.engine.resourcePrefix
      )
        return [];
      return [{ name: network.Name, gatewayId }];
    });
  }

  async egressNetworkProblem(request: DockerEgressNetworkRequest) {
    const inspect = await this.inspectOwnedNetwork(
      request.networkName,
      request.gatewayId,
    );
    if (!inspect) return null;
    const [config] = inspect.IPAM?.Config ?? [];
    if (!config?.Subnet || !config.Gateway || !config.IPRange)
      return `Network ${request.networkName} has no pinned IPv4 subnet.`;
    const bridge = inspect.Options?.[bridgeNameOption];
    if (bridge && bridge !== request.bridgeName)
      return `Network ${request.networkName} uses host bridge ${bridge} instead of ${request.bridgeName}.`;
    return null;
  }

  detachContainer(containerId: string, networkName: string) {
    return this.networks.disconnectContainerFromNetwork(
      containerId,
      networkName,
    );
  }

  async getBridgeInterface(networkName: string) {
    const inspect = await this.inspectNetworkIfPresent(networkName);
    if (!inspect) return null;
    return resolveBridgeInterface(
      inspect as BridgeNetworkInspect,
      await this.engineFlavor(),
    );
  }

  async findContainerByName(name: string) {
    const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const containers = await this.engine.read(
      (signal) =>
        this.engine.docker.listContainers({
          abortSignal: signal,
          all: true,
          filters: { name: [`^/?${escapedName}$`] },
        }),
      `Find container ${name}`,
    );
    const match = containers.find((item) => item.Names.includes(`/${name}`));
    if (!match) return null;
    const container: DockerEgressSourceContainer = {
      id: match.Id,
      name,
      image: match.Image,
      state: match.State,
      running: match.State === 'running',
      composeService: match.Labels?.[composeServiceLabel] || null,
      composeNetworks: composeNetworksOf(
        match,
        `${this.engine.resourcePrefix}-egress-`,
      ),
      networkNames: Object.keys(match.NetworkSettings?.Networks ?? {}),
    };
    return container;
  }

  async listNamespaceDependents(containerId: string, containerName: string) {
    const containers = await this.engine.read(
      (signal) =>
        this.engine.docker.listContainers({ abortSignal: signal, all: true }),
      `List containers sharing the network of ${containerName}`,
    );
    const modes = new Set([
      `container:${containerId}`,
      `container:${containerName}`,
    ]);
    return containers
      .filter(
        (container) =>
          container.Id !== containerId &&
          container.Labels?.[managedLabel] !== 'true' &&
          modes.has(container.HostConfig?.NetworkMode ?? ''),
      )
      .map((container): DockerNamespaceDependent => ({
        id: container.Id,
        name: container.Names[0]?.replace(/^\//, '') ?? container.Id,
        running: container.State === 'running',
      }));
  }

  async stopContainer(containerId: string, timeoutSeconds: number) {
    try {
      await this.engine.mutate(
        () =>
          this.engine.docker
            .getContainer(containerId)
            .stop({ t: timeoutSeconds }),
        `Stop container ${containerId}`,
        { resources: [dockerResource.container(containerId)] },
      );
    } catch (error) {
      if (!this.engine.isDockerNotModified(error)) throw error;
    }
  }

  async startContainer(containerId: string) {
    try {
      await this.engine.mutate(
        () => this.engine.docker.getContainer(containerId).start(),
        `Start container ${containerId}`,
        { resources: [dockerResource.container(containerId)] },
      );
    } catch (error) {
      if (!this.engine.isDockerNotModified(error)) throw error;
    }
  }

  async restartContainer(containerId: string, timeoutSeconds: number) {
    await this.engine.mutate(
      () =>
        this.engine.docker
          .getContainer(containerId)
          .restart({ t: timeoutSeconds }),
      `Restart container ${containerId}`,
      { resources: [dockerResource.container(containerId)] },
    );
  }

  async listCandidateContainers() {
    const containers = await this.engine.read(
      (signal) =>
        this.engine.docker.listContainers({
          abortSignal: signal,
          filters: { status: ['running'] },
        }),
      'List egress gateway candidate containers',
    );
    return containers
      .filter((container) => this.isCandidate(container))
      .map((container): DockerEgressCandidateContainer => ({
        id: container.Id,
        name: container.Names[0]?.replace(/^\//, '') ?? container.Id,
        image: container.Image,
        state: container.State,
      }));
  }

  watchContainerEvents(
    containerName: string,
    listener: (event: DockerContainerWatchEvent) => void,
  ) {
    const watch = new DockerContainerEventWatch(
      containerName,
      (signal) =>
        this.engine.streamDocker.getEvents({
          filters: {
            type: ['container', 'network'],
            event: [
              'create',
              'start',
              'die',
              'destroy',
              'connect',
              'disconnect',
            ],
          },
          // Dockerode forwards abortSignal but its published options omit it.
          ...{ abortSignal: signal },
        }),
      async () => (await this.findContainerByName(containerName))?.id ?? null,
      listener,
      this.logger,
    );
    watch.start();
    return () => watch.stop();
  }

  private isCandidate(container: Dockerode.ContainerInfo) {
    const networkMode = container.HostConfig?.NetworkMode ?? '';
    return (
      container.State === 'running' &&
      container.Labels?.[managedLabel] !== 'true' &&
      !container.Id.startsWith(this.engine.orchestratorHostname) &&
      !isRebroidServiceImage(container.Image) &&
      networkMode !== 'host' &&
      networkMode !== 'none' &&
      !networkMode.startsWith('container:')
    );
  }

  private labels(gatewayId: string) {
    return {
      [managedLabel]: 'true',
      [componentLabel]: egressNetworkComponent,
      [egressGatewayIdLabel]: gatewayId,
      [resourcePrefixLabel]: this.engine.resourcePrefix,
    };
  }

  private async describe(
    inspect: Dockerode.NetworkInspectInfo,
  ): Promise<DockerEgressNetwork> {
    const [config] = inspect.IPAM?.Config ?? [];
    if (!config?.Subnet || !config.Gateway || !config.IPRange) {
      throw new Error(
        `Egress network ${inspect.Name} has no pinned IPv4 subnet. Remove it so Rebroid can create it again.`,
      );
    }
    const plan = pinnedSubnetPlan(config.Subnet, config.Gateway);
    return {
      id: inspect.Id,
      name: inspect.Name,
      subnet: plan.subnet,
      hostIp: plan.gateway,
      vpnContainerIp: plan.fixedIp,
      bridgeInterface: resolveBridgeInterface(
        inspect as BridgeNetworkInspect,
        await this.engineFlavor(),
      ),
    };
  }

  /** The gateway's network, null when missing; refuses one it does not own. */
  private async inspectOwnedNetwork(networkName: string, gatewayId: string) {
    const inspect = await this.inspectNetworkIfPresent(networkName);
    if (!inspect) return null;
    const labels = inspect.Labels ?? {};
    if (
      labels[managedLabel] !== 'true' ||
      labels[componentLabel] !== egressNetworkComponent ||
      labels[egressGatewayIdLabel] !== gatewayId ||
      labels[resourcePrefixLabel] !== this.engine.resourcePrefix
    ) {
      throw new Error(
        `Docker network ${networkName} is not managed by this egress gateway. Remove or rename it.`,
      );
    }
    return inspect;
  }

  private async inspectNetworkIfPresent(networkName: string) {
    try {
      return await this.engine.read(
        () =>
          this.engine.docker
            .getNetwork(networkName)
            .inspect() as Promise<Dockerode.NetworkInspectInfo>,
        `Inspect network ${networkName}`,
      );
    } catch (error) {
      if (this.engine.isDockerNotFound(error)) return null;
      throw error;
    }
  }

  private inspectContainer(containerId: string) {
    return this.engine.read(
      (signal) =>
        this.engine.docker
          .getContainer(containerId)
          .inspect({ abortSignal: signal }),
      `Inspect container ${containerId} networks`,
    );
  }

  /** Docker and Podman name bridges differently; read the engine once. */
  private engineFlavor() {
    this.flavor ??= this.engine
      .read(() => this.engine.docker.version(), 'Read container engine version')
      .then(engineFlavorFromVersion)
      .catch(() => {
        this.flavor = undefined;
        return 'unknown' as const;
      });
    return this.flavor;
  }
}
