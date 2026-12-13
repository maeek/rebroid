import { Injectable } from '@nestjs/common';
import type {
  HostBridgeNetworkingAvailability,
  HostBridgeNetworkingPort,
} from '../../../device-runtime/contracts/runtime-host-capabilities.port';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { isRootlessEngine } from '../../health/utils/runtime-suitability';
import { DockerEgressNetworksService } from './docker-egress-networks.service';

/** Default bridge network names on Docker and Podman. */
const defaultBridgeNetworks = ['bridge', 'podman'];

const unavailable = (reason: string): HostBridgeNetworkingAvailability => ({
  available: false,
  reason,
});

const networkDrivers = (info: unknown) => {
  const plugins = (info as { Plugins?: { Network?: unknown } } | null)?.Plugins;
  return Array.isArray(plugins?.Network)
    ? plugins.Network.filter(
        (driver): driver is string => typeof driver === 'string',
      )
    : null;
};

/**
 * Egress gateways route device traffic between host bridges, so the engine
 * must be rootful, run on this host, and report its bridge interfaces.
 */
@Injectable()
export class DockerBridgeNetworkingService implements HostBridgeNetworkingPort {
  constructor(
    private readonly engine: DockerEngineService,
    private readonly egressNetworks: DockerEgressNetworksService,
  ) {}

  async bridgeNetworking(): Promise<HostBridgeNetworkingAvailability> {
    try {
      return await this.assess();
    } catch (error) {
      return unavailable(
        `The container engine could not be checked: ${this.engine.errorMessage(error)}`,
      );
    }
  }

  private async assess() {
    const info = await this.engine.info();
    if (isRootlessEngine(info)) {
      return unavailable(
        'The container engine is rootless, so device traffic cannot be routed between host bridges. Use a rootful engine.',
      );
    }
    const operatingSystem = (info as { OperatingSystem?: unknown })
      .OperatingSystem;
    if (
      typeof operatingSystem === 'string' &&
      operatingSystem.toLowerCase().includes('docker desktop')
    ) {
      return unavailable(
        'Docker Desktop runs containers in a virtual machine, so the host cannot route device traffic between its bridges.',
      );
    }
    const drivers = networkDrivers(info);
    if (drivers && !drivers.includes('bridge')) {
      return unavailable(
        'The container engine does not provide the bridge network driver.',
      );
    }
    const networks = await this.engine.read(
      (signal) =>
        this.engine.docker.listNetworks({
          abortSignal: signal,
          filters: { driver: ['bridge'] },
        }),
      'List bridge networks',
    );
    const network =
      networks.find(({ Name }) => defaultBridgeNetworks.includes(Name)) ??
      networks[0];
    if (!network) {
      return unavailable('The container engine has no bridge network.');
    }
    if (!(await this.egressNetworks.getBridgeInterface(network.Name))) {
      return unavailable(
        'The container engine does not report which host interface its bridge networks use, so device traffic cannot be routed between them. Use Docker, or a recent Podman, running rootful directly on this Linux host rather than in a virtual machine.',
      );
    }
    return { available: true, reason: null };
  }
}
