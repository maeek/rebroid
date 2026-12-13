import { Injectable, Logger } from '@nestjs/common';
import type Dockerode from 'dockerode';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { dockerResource } from '../../engine/utils/docker-mutation-queue';
import { DockerNetworkRuntimeService } from '../../networks/services/docker-network-runtime.service';
import { createPinnedNetwork } from '../../networks/utils/create-pinned-network';
import { pinnedSubnetPlan } from '../../networks/utils/pinned-subnet';
import type {
  DockerContainerInterface,
  DockerContainerWatchEvent,
  DockerEgressCandidateContainer,
  DockerEgressNetwork,
  DockerEgressNetworkRequest,
  DockerEgressNetworksPort,
  DockerEgressSourceContainer,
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
          Options: { 'com.docker.network.bridge.name': request.bridgeName },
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
      const address = endpoint.IPAMConfig?.IPv4Address || endpoint.IPAddress;
      if (address === ipv4) return containerInterfaces(inspect);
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
      // A lost response may still have attached the container.
      if (
        !this.engine.isTransientDockerTransportError(error) &&
        !this.engine.isContainerAlreadyConnectedToNetwork(error) &&
        !this.engine.isDockerConflict(error)
      ) {
        throw error;
      }
      const current = await this.inspectContainer(containerId);
      const attached = current.NetworkSettings?.Networks?.[networkName];
      if ((attached?.IPAMConfig?.IPv4Address || attached?.IPAddress) !== ipv4) {
        throw error;
      }
      return containerInterfaces(current);
    }
    return containerInterfaces(await this.inspectContainer(containerId));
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
    };
    return container;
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
      labels[egressGatewayIdLabel] !== gatewayId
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
