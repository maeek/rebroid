import type {
  EgressGatewayRouteSummary,
  EgressGatewaysPort,
  EgressGatewayState,
  EgressRoutedDevicesSource,
  EgressRouteReapplier,
} from '../../egress-gateways/contracts/egress-gateways.port';

/** The gateways a test adds, and what the workspaces registered with them. */
export class FakeEgressGateways implements Pick<
  EgressGatewaysPort,
  'describeGateways' | 'registerRoutedDevices' | 'registerRouteReapplier'
> {
  readonly known = new Map<string, EgressGatewayRouteSummary>();
  readonly sources: EgressRoutedDevicesSource[] = [];
  readonly reappliers: EgressRouteReapplier[] = [];

  async describeGateways(ids: readonly string[]) {
    return new Map([...this.known].filter(([id]) => ids.includes(id)));
  }

  registerRoutedDevices(source: EgressRoutedDevicesSource) {
    this.sources.push(source);
    return () => void this.sources.splice(this.sources.indexOf(source), 1);
  }

  registerRouteReapplier(reapplier: EgressRouteReapplier) {
    this.reappliers.push(reapplier);
    return () =>
      void this.reappliers.splice(this.reappliers.indexOf(reapplier), 1);
  }

  /** The gateway's state changed, which it tells those who use it. */
  async setState(id: string, state: EgressGatewayState) {
    this.known.set(id, { ...this.known.get(id)!, state });
    for (const source of this.sources) await source.routeChanged(id);
  }
}
