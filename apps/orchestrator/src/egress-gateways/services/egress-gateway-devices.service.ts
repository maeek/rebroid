import { Injectable, Logger } from '@nestjs/common';
import { getErrorMessage } from '../../common/error-message';
import type {
  EgressGatewayDevice,
  EgressPendingRestoresSource,
  EgressRoutedDevicesSource,
} from '../contracts/egress-gateways.port';

const byName = (left: EgressGatewayDevice, right: EgressGatewayDevice) =>
  left.name.localeCompare(right.name) || left.id.localeCompare(right.id);

/**
 * The devices that use each gateway, from the sources the device and
 * automation modules register: they depend on this module, so it cannot
 * depend on them.
 */
@Injectable()
export class EgressGatewayDevicesService {
  private readonly logger = new Logger(EgressGatewayDevicesService.name);
  private readonly routed = new Set<EgressRoutedDevicesSource>();
  private readonly pendingRestores = new Set<EgressPendingRestoresSource>();

  registerRoutedDevices(source: EgressRoutedDevicesSource) {
    this.routed.add(source);
    return () => {
      this.routed.delete(source);
    };
  }

  registerPendingRestores(source: EgressPendingRestoresSource) {
    this.pendingRestores.add(source);
    return () => {
      this.pendingRestores.delete(source);
    };
  }

  /** Tells the devices of the gateway that its name or state changed. Never throws, and nothing waits for it. */
  routeChanged(gatewayId: string) {
    for (const source of this.routed)
      source
        .routeChanged(gatewayId)
        .catch((error: unknown) =>
          this.logger.warn(
            `Could not announce a change of egress gateway ${gatewayId}: ${getErrorMessage(error)}`,
          ),
        );
  }

  /** Routed device counts by gateway id; gateways without devices are absent. */
  async countRouted() {
    const counts = new Map<string, number>();
    for (const source of this.routed) {
      for (const [gatewayId, count] of await source.countRouted())
        counts.set(gatewayId, (counts.get(gatewayId) ?? 0) + count);
    }
    return counts;
  }

  /**
   * Devices routed through the gateway (any gateway when none is given), and
   * devices a pending run restore would route back through it, by name.
   */
  async listUsing(gatewayId?: string): Promise<EgressGatewayDevice[]> {
    const devices = new Map<string, EgressGatewayDevice>();
    // Routes before restore records: a run records its restore before it
    // changes the route, so a device it switches meanwhile shows up in one.
    for (const source of this.routed) {
      for (const device of await source.listRouted(gatewayId))
        devices.set(device.id, device);
    }
    const pendingIds = new Set<string>();
    for (const source of this.pendingRestores) {
      for (const id of await source(gatewayId)) pendingIds.add(id);
    }
    const missing = [...pendingIds].filter((id) => !devices.has(id));
    // A restore of a device that was removed since restores nothing.
    if (missing.length)
      for (const source of this.routed)
        for (const device of await source.findDevices(missing))
          devices.set(device.id, device);
    return [...devices.values()].sort(byName);
  }
}
