import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { normalizeIpv4Cidr } from '@rebroid/core/firewall/policy';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import type { DockerOperationOptions } from '../../contracts/docker-operation-options';
import type {
  DockerNetworkAttachmentTimings,
  DockerNetworkConnectObservation,
  DockerNetworkRuntimePort,
} from '../../contracts/docker-network-runtime.port';
import {
  androidKind,
  belongsTo,
  resourceLabels,
  type ManagedOwner,
} from '../../contracts/resource-labels';
import { dockerResource } from '../../engine/utils/docker-mutation-queue';
import { createPinnedNetwork } from '../utils/create-pinned-network';
import { pinnedFixedIp } from '../utils/pinned-subnet';

/** A plain id names an Android device. */
const ownerOf = (owner: string | ManagedOwner): ManagedOwner =>
  typeof owner === 'string' ? { kind: androidKind, id: owner } : owner;

@Injectable()
export class DockerNetworkRuntimeService implements DockerNetworkRuntimePort {
  private readonly logger = new Logger(DockerNetworkRuntimeService.name);

  constructor(private readonly engine: DockerEngineService) {}

  /**
   * Creates the app network if it does not exist already.
   * App networks are routable so host Docker can provide normal DNS and NAT egress.
   * Outbound restriction is handled separately by NetworkPolicyService when enabled.
   */
  async createIsolatedNetwork(
    applicationId: string,
    networkName: string,
    { requireFixedIp = false }: { requireFixedIp?: boolean } = {},
  ) {
    const existing = await this.findNetworkByName(networkName);
    if (existing) {
      return this.ensureRoutableNetwork(
        applicationId,
        networkName,
        existing,
        requireFixedIp,
      );
    }

    try {
      return await this.createNetwork(
        applicationId,
        networkName,
        requireFixedIp,
      );
    } catch (error) {
      if (!this.engine.isResourceAlreadyExists(error)) {
        throw error;
      }

      const duplicate = await this.findNetworkByName(networkName);
      if (duplicate) {
        return this.ensureRoutableNetwork(
          applicationId,
          networkName,
          duplicate,
          requireFixedIp,
        );
      }

      throw error;
    }
  }

  /**
   * Attaches the orchestrator container to the app network when its container id is known.
   * Without this, control-plane access must come from another route.
   */
  async connectOrchestratorToNetwork(networkName: string) {
    const orchestrator = await this.inspectOrchestratorContainer();
    if (!orchestrator) {
      this.logger.warn(
        `The orchestrator is not identifiable on this container engine. Continuing without attaching it to ${networkName}.`,
      );
      return;
    }
    if (orchestrator.NetworkSettings?.Networks?.[networkName]?.EndpointID) {
      return;
    }

    // Network attachment APIs can require the full ID even if inspect accepts a short ID.
    await this.connectContainerToNetwork(orchestrator.Id, networkName);
  }

  async getContainerIpOnNetwork(containerId: string, networkName: string) {
    const inspect = await this.engine.coalesceRead(
      `container-inspect:${containerId}`,
      () => this.engine.docker.getContainer(containerId).inspect(),
      `Inspect container ${containerId} on network ${networkName}`,
    );
    return inspect.NetworkSettings?.Networks?.[networkName]?.IPAddress || null;
  }

  /**
   * The machine's fixed address on its app network, or null when the network
   * predates subnet pinning or does not exist.
   */
  async getDeviceFixedIp(owner: string | ManagedOwner, networkName: string) {
    const inspect = await this.inspectNetworkIfPresent(networkName);
    if (!inspect) return null;
    if (!this.isManagedAppNetwork(inspect.Labels, owner)) {
      throw new Error(
        `Docker network ${networkName} is not managed by this application.`,
      );
    }
    if (inspect.EnableIPv6) return null;
    return pinnedFixedIp(inspect.IPAM?.Config);
  }

  async getNetworkGateway(networkName: string) {
    const network = await this.engine.read(
      () => this.engine.docker.getNetwork(networkName).inspect(),
      `Inspect network ${networkName}`,
    );
    return network.IPAM?.Config?.find((item) => item.Gateway)?.Gateway ?? null;
  }

  async getManagedIpv4Subnet(
    owner: string | ManagedOwner,
    networkName: string,
  ) {
    const inspect = await this.inspectNetworkIfPresent(networkName);
    const [subnet] = inspect?.IPAM?.Config ?? [];
    const cidr = subnet?.Subnet ? normalizeIpv4Cidr(subnet.Subnet) : null;
    if (
      !inspect ||
      !this.isManagedAppNetwork(inspect.Labels, owner) ||
      inspect.EnableIPv6 ||
      inspect.IPAM?.Config?.length !== 1 ||
      !cidr ||
      cidr.endsWith('/0')
    ) {
      throw new Error(
        'Restricted startup requires a managed network with one IPv4 subnet.',
      );
    }
    return cidr;
  }

  /**
   * Resolves the orchestrator container IP on the app network when attached.
   * Missing orchestrator metadata is treated as unavailable instead of an error.
   */
  async getOrchestratorIp(networkName: string) {
    try {
      const orchestrator = await this.inspectOrchestratorContainer();
      return (
        orchestrator?.NetworkSettings?.Networks?.[networkName]?.IPAddress ||
        null
      );
    } catch {
      return null;
    }
  }

  private async inspectOrchestratorContainer() {
    const hostname = this.engine.orchestratorHostname;
    try {
      const inspect = await this.engine.coalesceRead(
        'orchestrator-container-inspect',
        () => this.engine.docker.getContainer(hostname).inspect(),
        'Inspect orchestrator container by hostname',
      );
      return inspect.Id.startsWith(hostname) ||
        inspect.Config?.Hostname === hostname
        ? inspect
        : null;
    } catch (error) {
      if (this.engine.isDockerNotFound(error)) return null;
      throw error;
    }
  }

  async connectContainerToNetwork(
    containerId: string,
    networkName: string,
    timings?: DockerNetworkAttachmentTimings,
    options?: DockerOperationOptions,
  ) {
    const queuedAt = performance.now();
    const attempt = { dispatched: false, admitted: false };
    try {
      await this.engine.mutate(
        async () => {
          attempt.admitted = true;
          if (timings)
            timings.dockerMutationQueueMs += Math.round(
              performance.now() - queuedAt,
            );
          options?.signal?.throwIfAborted();
          options?.deadline?.throwIfExpired();
          attempt.dispatched = true;
          await this.dispatchNetworkConnect(containerId, networkName, timings);
        },
        `Connect container ${containerId} to network ${networkName}`,
        {
          ...options,
          resources: [
            dockerResource.network(networkName),
            dockerResource.container(containerId),
          ],
        },
      );
    } catch (error) {
      if (!attempt.dispatched) throw error;
      await this.acceptConvergedNetworkConnect(
        error,
        containerId,
        networkName,
        timings,
      );
    } finally {
      if (!attempt.admitted && timings)
        timings.dockerMutationQueueMs += Math.round(
          performance.now() - queuedAt,
        );
    }
  }

  /** Sends one connect request and records its outcome and duration. */
  private async dispatchNetworkConnect(
    containerId: string,
    networkName: string,
    timings?: DockerNetworkAttachmentTimings,
  ) {
    const observation: DockerNetworkConnectObservation = {
      requestId: randomUUID(),
      containerId,
      networkName,
      transport: this.engine.transport,
      dispatchedAt: new Date().toISOString(),
      outcome: 'pending',
    };
    if (timings) timings.networkConnect = observation;
    this.logger.debug({
      event: 'docker_network_connect_dispatched',
      ...observation,
    });
    const connectedAt = performance.now();
    try {
      await this.engine.docker
        .getNetwork(networkName)
        .connect({ Container: containerId });
      observation.outcome = 'fulfilled';
    } catch (error) {
      observation.outcome = 'rejected';
      throw error;
    } finally {
      const elapsedMs = Math.round(performance.now() - connectedAt);
      observation.settledAt = new Date().toISOString();
      this.logger.debug({
        event: 'docker_network_connect_settled',
        ...observation,
        elapsedMs,
      });
      if (timings) timings.networkConnectMs += elapsedMs;
    }
  }

  /**
   * A dispatched connect that failed with a conflict or a transient transport
   * error may still have attached the container. Accept it when the network
   * reports the membership; rethrow otherwise.
   */
  private async acceptConvergedNetworkConnect(
    error: unknown,
    containerId: string,
    networkName: string,
    timings?: DockerNetworkAttachmentTimings,
  ) {
    const transportError = this.engine.isTransientDockerTransportError(error);
    if (
      !transportError &&
      !this.engine.isDockerConflict(error) &&
      !this.engine.isContainerAlreadyConnectedToNetwork(error)
    ) {
      throw error;
    }

    const convergenceStartedAt = performance.now();
    try {
      if (transportError) await delay(300);
      if (!(await this.observeNetworkMembership(containerId, networkName))) {
        throw error;
      }
    } finally {
      if (timings)
        timings.networkConvergenceMs += Math.round(
          performance.now() - convergenceStartedAt,
        );
    }
    if (transportError) {
      this.logger.warn(
        `Accepted container ${containerId} network attachment after a transient Docker transport error.`,
      );
    }
  }

  async disconnectContainerFromNetwork(
    containerId: string,
    networkName: string,
  ) {
    const network = this.engine.docker.getNetwork(networkName);
    try {
      await this.engine.mutate(
        () =>
          network.disconnect({
            Container: containerId,
            Force: true,
          }),
        `Disconnect container ${containerId} from network ${networkName}`,
        {
          resources: [
            dockerResource.network(networkName),
            dockerResource.container(containerId),
          ],
        },
      );
    } catch (error) {
      if (this.engine.isDockerNotFound(error)) return;
      const transportError = this.engine.isTransientDockerTransportError(error);
      if (
        !transportError &&
        !this.engine.isDockerConflict(error) &&
        !this.engine.isContainerAlreadyDisconnectedFromNetwork(error)
      ) {
        throw error;
      }

      if (transportError) await delay(300);
      const attached = await this.observeNetworkMembership(
        containerId,
        networkName,
      );
      if (attached !== false) {
        throw error;
      }
    }
  }

  async removeNetwork(networkName: string, applicationId?: string) {
    const inspect = await this.inspectNetworkIfPresent(networkName);
    if (!inspect) return;
    if (
      applicationId &&
      !this.isManagedAppNetwork(inspect.Labels, applicationId)
    ) {
      throw new Error(
        `Docker network ${networkName} is not managed by this application.`,
      );
    }

    await Promise.all(
      Object.keys(inspect.Containers ?? {}).map((containerId) =>
        this.disconnectContainerFromNetwork(containerId, inspect.Id),
      ),
    );

    try {
      await this.engine.mutate(
        () => this.engine.docker.getNetwork(inspect.Id).remove(),
        `Remove network ${networkName}`,
        {
          resources: [
            dockerResource.network(networkName),
            dockerResource.network(inspect.Id),
          ],
        },
      );
    } catch (error) {
      if (!this.engine.isDockerNotFound(error)) {
        throw error;
      }
    }
  }

  private async observeNetworkMembership(
    containerId: string,
    networkName: string,
  ) {
    const inspect = await this.inspectNetworkIfPresent(networkName).catch(
      () => undefined,
    );
    if (inspect === undefined) return undefined;
    return Object.hasOwn(inspect?.Containers ?? {}, containerId);
  }

  private async inspectNetworkIfPresent(networkName: string) {
    try {
      return await this.engine.read(
        () => this.engine.docker.getNetwork(networkName).inspect(),
        `Inspect network ${networkName}`,
      );
    } catch (error) {
      if (this.engine.isDockerNotFound(error)) {
        return null;
      }

      throw error;
    }
  }

  private async findNetworkByName(name: string) {
    const networks = await this.engine.read(
      (signal) =>
        this.engine.docker.listNetworks({
          abortSignal: signal,
          filters: { name: [name] },
        }),
      `List networks while finding ${name}`,
    );
    const network = networks.find((item) => item.Name === name);
    return network ? this.engine.docker.getNetwork(network.Id) : undefined;
  }

  /**
   * App networks are IPv4 only, with a pinned subnet whose lower half holds
   * the device's fixed address. When the engine's address pool is too small
   * to pin, a device without a gateway keeps a dynamic address; a routed
   * device needs its fixed address, so its network fails instead.
   */
  private async createNetwork(
    applicationId: string,
    networkName: string,
    requireFixedIp: boolean,
  ) {
    return createPinnedNetwork(
      this.engine,
      {
        Name: networkName,
        Internal: false,
        Labels: this.engine.labels(ownerOf(applicationId), 'network'),
      },
      {
        fixedAddressFor: requireFixedIp
          ? 'a device routed through an egress gateway'
          : null,
      },
    );
  }

  private async ensureRoutableNetwork(
    applicationId: string,
    networkName: string,
    network: ReturnType<DockerEngineService['docker']['getNetwork']>,
    requireFixedIp: boolean,
  ) {
    const inspect = await this.engine.read(
      () => network.inspect(),
      `Inspect network ${networkName}`,
    );
    // The network isolates this device, so never join one another app or tool owns.
    if (!this.isManagedAppNetwork(inspect.Labels, applicationId)) {
      throw new Error(
        `Docker network ${networkName} is not managed by this application. Remove or rename it before provisioning.`,
      );
    }

    if (!inspect.Internal) {
      return network;
    }

    const attachedContainerIds = Object.keys(inspect.Containers ?? {});
    if (attachedContainerIds.length > 0) {
      throw new Error(
        `Docker network ${networkName} is internal, so containers on it cannot use internet or external DNS. Stop and recreate this app so Rebroid can create a routable network.`,
      );
    }

    this.logger.warn(
      `Recreating stale internal app network ${networkName} so containers can use normal Docker egress.`,
    );
    await this.engine.mutate(
      () => network.remove(),
      `Remove stale network ${networkName}`,
      { resources: [dockerResource.network(networkName)] },
    );
    return this.createNetwork(applicationId, networkName, requireFixedIp);
  }

  private isManagedAppNetwork(
    labels: Record<string, string> | undefined,
    owner: string | ManagedOwner,
  ) {
    return (
      belongsTo(labels, ownerOf(owner)) &&
      labels?.[resourceLabels.component] === 'network'
    );
  }
}
