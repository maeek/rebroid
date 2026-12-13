import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { egressRouteTable } from '@rebroid/core/firewall/policy';
import { randomUUID } from 'node:crypto';
import { errorBody } from '../../common/errors/error-body';
import { getErrorMessage } from '../../common/error-message';
import {
  DOCKER_EGRESS_ADAPTER,
  type DockerEgressAdapterPort,
} from '../../docker/contracts/docker-egress-adapter.port';
import {
  DOCKER_EGRESS_NETWORKS,
  type DockerEgressNetworksPort,
} from '../../docker/contracts/docker-egress-networks.port';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import type {
  EgressGatewayCandidate,
  EgressGatewayDevice,
  EgressGatewayExitIpTest,
  EgressGatewayList,
  EgressGatewayRouteSummary,
  EgressGatewaySection,
  EgressGatewaysPort,
  EgressGatewayView,
  EgressPendingRestoresSource,
  EgressRoutedDevicesSource,
  EgressRouteReapplier,
} from '../contracts/egress-gateways.port';
import type { EgressGateway } from '../persistence/egress-gateway.entity';
import {
  EgressGatewaysRepository,
  isReferenceViolation,
  uniqueViolationColumn,
} from '../persistence/egress-gateways.repository';
import {
  containerNamePattern,
  EGRESS_GATEWAY_NAME_MAX_LENGTH,
} from '../utils/egress-gateway-names';
import { EgressGatewayAvailabilityService } from './egress-gateway-availability.service';
import { EgressGatewayDevicesService } from './egress-gateway-devices.service';
import { EgressGatewaySupervisorService } from './egress-gateway-supervisor.service';

/** Route table slots `0..999` map to tables `52000..52999`. */
const ROUTE_TABLE_SLOTS = 1000;
const EXIT_IP_TIMEOUT_MS = 30_000;
/** Allocations that lost a route table slot race before giving up. */
const SLOT_ATTEMPTS = 3;

const iso = (value: Date | null) => (value ? value.toISOString() : null);

const freeRouteTableSlot = (used: number[]) => {
  const taken = new Set(used);
  for (let slot = 0; slot < ROUTE_TABLE_SLOTS; slot += 1)
    if (!taken.has(slot)) return slot;
  return null;
};

/**
 * Gateway records and commands; the supervisor keeps their containers routed.
 * A container serves one gateway only: two adapters in one network namespace
 * would fight over the same iptables chains and routing rule.
 */
@Injectable()
export class EgressGatewaysService implements EgressGatewaysPort {
  private readonly logger = new Logger(EgressGatewaysService.name);
  /** Serializes creates and deletes, which allocate and free route table slots and bridge names. */
  private changes: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly gateways: EgressGatewaysRepository,
    private readonly supervisor: EgressGatewaySupervisorService,
    private readonly availability: EgressGatewayAvailabilityService,
    private readonly devices: EgressGatewayDevicesService,
    private readonly features: FeatureFlagsService,
    private readonly config: ConfigService,
    @Inject(DOCKER_EGRESS_NETWORKS)
    private readonly networks: DockerEgressNetworksPort,
    @Inject(DOCKER_EGRESS_ADAPTER)
    private readonly adapter: DockerEgressAdapterPort,
  ) {}

  async list(): Promise<EgressGatewayList> {
    const [availability, gateways, counts] = await Promise.all([
      this.availability.availability(),
      this.gateways.list(),
      this.devices.countRouted(),
    ]);
    return {
      availability,
      gateways: gateways.map((gateway) =>
        this.view(gateway, counts.get(gateway.id) ?? 0),
      ),
    };
  }

  async getGateway(id: string) {
    const gateway = await this.gateways.findById(id);
    return gateway ? this.viewWithCount(gateway) : null;
  }

  async describeGateways(ids: readonly string[]) {
    const gateways = await this.gateways.findByIds([...new Set(ids)]);
    return new Map<string, EgressGatewayRouteSummary>(
      gateways.map(({ id, name }) => [
        id,
        { id, name, state: this.supervisor.state(id) },
      ]),
    );
  }

  async findGateway(idOrName: string) {
    const gateway =
      (await this.gateways.findById(idOrName)) ??
      (await this.gateways.findByName(idOrName));
    return gateway ? this.viewWithCount(gateway) : null;
  }

  getAvailability() {
    return this.availability.availability();
  }

  async listCandidates(): Promise<EgressGatewayCandidate[]> {
    this.features.assertEnabled('feature.egress-gateways');
    const [containers, gateways] = await Promise.all([
      this.networks.listCandidateContainers(),
      this.gateways.list(),
    ]);
    const used = new Set(gateways.map(({ containerName }) => containerName));
    return containers
      .filter(({ name }) => !used.has(name))
      .map(({ id, name, image, state }) => ({ id, name, image, state }))
      .sort((left, right) => left.name.localeCompare(right.name));
  }

  async create(input: { name: string; containerName: string }) {
    this.features.assertEnabled('feature.egress-gateways');
    const name = this.validName(input.name);
    const containerName = input.containerName.trim();
    if (!containerNamePattern.test(containerName))
      throw this.invalid('containerName', 'Choose a container by its name.');
    return this.serialized(async () => {
      const availability = await this.availability.availability();
      if (!availability.available) {
        throw new ServiceUnavailableException(
          errorBody(
            'unavailable',
            availability.reason ?? 'Egress gateways are unavailable.',
            { statusCode: 503 },
          ),
        );
      }
      await this.assertNameFree(name);
      const owner = await this.gateways.findByContainerName(containerName);
      if (owner) throw this.containerTaken(containerName, owner.name);
      const candidate = (await this.networks.listCandidateContainers()).find(
        (container) => container.name === containerName,
      );
      if (!candidate) {
        throw this.invalid(
          'containerName',
          `Container ${containerName} is not running or is managed by Rebroid. Choose a running container of your own.`,
        );
      }
      for (let attempt = 1; ; attempt += 1) {
        const routeTableSlot = freeRouteTableSlot(
          await this.gateways.usedRouteTableSlots(),
        );
        if (routeTableSlot === null) {
          throw new ConflictException(
            errorBody('conflict', 'Remove an egress gateway to add another.', {
              statusCode: 409,
            }),
          );
        }
        const gateway = await this.insertGateway({
          name,
          containerName,
          containerId: candidate.id,
          routeTableSlot,
          retrySlot: attempt < SLOT_ATTEMPTS,
        });
        if (!gateway) continue;
        this.supervisor.supervise(gateway);
        await this.supervisor.reconcileNow(gateway.id);
        return this.view(gateway, 0);
      }
    });
  }

  /** Null when another gateway took the route table slot meanwhile and the caller may retry. */
  private async insertGateway(input: {
    name: string;
    containerName: string;
    containerId: string;
    routeTableSlot: number;
    retrySlot: boolean;
  }) {
    const id = randomUUID();
    const networkName = this.networks.egressNetworkName(id);
    const network = await this.networks.createEgressNetwork({
      gatewayId: id,
      networkName,
      bridgeName: this.networks.egressBridgeName(input.routeTableSlot),
    });
    try {
      return await this.gateways.insert({
        id,
        name: input.name,
        containerName: input.containerName,
        lastContainerId: input.containerId,
        egressNetworkName: networkName,
        gatewayIp: network.vpnContainerIp,
        routeTableSlot: input.routeTableSlot,
      });
    } catch (error) {
      await this.networks
        .removeEgressNetwork(networkName, id)
        .catch((cleanupError: unknown) =>
          this.logger.warn(
            `Could not remove egress network ${networkName}: ${getErrorMessage(cleanupError)}`,
          ),
        );
      const column = uniqueViolationColumn(error);
      if (column === 'name') throw this.nameTaken(input.name);
      if (column === 'containerName')
        throw this.containerTaken(input.containerName);
      if (column === 'routeTableSlot' && input.retrySlot) return null;
      throw error;
    }
  }

  async rename(id: string, newName: string) {
    const name = this.validName(newName);
    const gateway = await this.requireGateway(id);
    if (gateway.name !== name) {
      await this.assertNameFree(name);
      try {
        await this.gateways.update(id, { name });
      } catch (error) {
        if (uniqueViolationColumn(error) === 'name') throw this.nameTaken(name);
        throw error;
      }
    }
    return this.viewWithCount(await this.requireGateway(id));
  }

  async delete(id: string) {
    return this.serialized(async () => {
      const gateway = await this.requireGateway(id);
      const devices = await this.devices.listUsing(id);
      if (devices.length) throw this.inUse(gateway, devices);
      await this.supervisor.stop(id);
      try {
        await this.adapter.removeAdapter(id);
        await this.networks.removeEgressNetwork(gateway.egressNetworkName, id);
        await this.gateways.delete(id);
      } catch (error) {
        // A device took the gateway meanwhile, or cleanup failed: keep it routed.
        this.supervisor.supervise(gateway);
        void this.supervisor.reconcileNow(id);
        if (isReferenceViolation(error))
          throw this.inUse(gateway, await this.devices.listUsing(id));
        throw error;
      }
    });
  }

  async testConnection(id: string): Promise<EgressGatewayExitIpTest> {
    this.features.assertEnabled('feature.egress-gateways');
    const gateway = await this.requireGateway(id);
    let exit: { ip: string; country: string | null };
    try {
      exit = await this.adapter.testExitIp(
        id,
        this.config.getOrThrow<string>('app.egressGateways.exitIpUrl'),
        { timeoutMs: EXIT_IP_TIMEOUT_MS },
      );
    } catch (error) {
      this.logger.warn(
        `Exit IP test of egress gateway ${gateway.name} failed: ${getErrorMessage(error)}`,
      );
      throw new ServiceUnavailableException(
        errorBody(
          'unavailable',
          'The gateway could not reach the exit IP service. Check that its container runs and its tunnel is up.',
          { statusCode: 503, retryable: true },
        ),
      );
    }
    const testedAt = new Date();
    await this.gateways.update(id, {
      lastExitIp: exit.ip,
      lastExitCountry: exit.country,
      lastTestedAt: testedAt,
    });
    return {
      exitIp: exit.ip,
      country: exit.country,
      testedAt: testedAt.toISOString(),
    };
  }

  async resolveEgressSection(
    gatewayId: string,
  ): Promise<EgressGatewaySection | null> {
    const gateway = await this.gateways.findById(gatewayId);
    if (!gateway?.gatewayIp) return null;
    return {
      gatewayId,
      gatewayIp: gateway.gatewayIp,
      egressBridge:
        this.supervisor.bridgeInterface(gatewayId) ??
        this.networks.egressBridgeName(gateway.routeTableSlot),
      table: egressRouteTable(gateway.routeTableSlot),
    };
  }

  registerRouteReapplier(reapplier: EgressRouteReapplier) {
    return this.supervisor.registerReapplier(reapplier);
  }

  registerRoutedDevices(source: EgressRoutedDevicesSource) {
    return this.devices.registerRoutedDevices(source);
  }

  registerPendingRestores(source: EgressPendingRestoresSource) {
    return this.devices.registerPendingRestores(source);
  }

  private serialized<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.changes.then(operation, operation);
    this.changes = result.catch(() => undefined);
    return result;
  }

  private async viewWithCount(gateway: EgressGateway) {
    const counts = await this.devices.countRouted();
    return this.view(gateway, counts.get(gateway.id) ?? 0);
  }

  private view(gateway: EgressGateway, deviceCount: number): EgressGatewayView {
    return {
      id: gateway.id,
      name: gateway.name,
      sourceType: gateway.sourceType,
      containerName: gateway.containerName,
      containerId: gateway.lastContainerId,
      state: this.supervisor.state(gateway.id),
      lastExitIp: gateway.lastExitIp,
      lastExitCountry: gateway.lastExitCountry,
      lastTestedAt: iso(gateway.lastTestedAt),
      deviceCount,
      createdAt: gateway.createdAt.toISOString(),
      updatedAt: gateway.updatedAt.toISOString(),
    };
  }

  private async requireGateway(id: string) {
    const gateway = await this.gateways.findById(id);
    if (gateway) return gateway;
    throw new NotFoundException(
      errorBody('not_found', 'Egress gateway not found.', { statusCode: 404 }),
    );
  }

  private validName(value: string) {
    const name = value.trim();
    if (!name || name.length > EGRESS_GATEWAY_NAME_MAX_LENGTH)
      throw this.invalid(
        'name',
        `Use a name of 1 to ${EGRESS_GATEWAY_NAME_MAX_LENGTH} characters.`,
      );
    return name;
  }

  private async assertNameFree(name: string) {
    if (await this.gateways.findByName(name)) throw this.nameTaken(name);
  }

  private invalid(field: string, message: string) {
    return new BadRequestException(
      errorBody('validation', message, { statusCode: 400, fields: [field] }),
    );
  }

  private nameTaken(name: string) {
    return new ConflictException(
      errorBody('conflict', `An egress gateway named ${name} already exists.`, {
        statusCode: 409,
        fields: ['name'],
      }),
    );
  }

  private containerTaken(containerName: string, ownerName?: string) {
    return new ConflictException(
      errorBody(
        'conflict',
        ownerName
          ? `Container ${containerName} is already the egress gateway ${ownerName}.`
          : `Container ${containerName} is already an egress gateway.`,
        { statusCode: 409, fields: ['containerName'] },
      ),
    );
  }

  private inUse(gateway: EgressGateway, devices: EgressGatewayDevice[]) {
    return new ConflictException(
      errorBody(
        'egress_gateway_in_use',
        `Set these devices to Direct or another gateway before deleting ${gateway.name}: ${devices.map(({ name }) => name).join(', ')}.`,
        { statusCode: 409, details: { devices } },
      ),
    );
  }
}
