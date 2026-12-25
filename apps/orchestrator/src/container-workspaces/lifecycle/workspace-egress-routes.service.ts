import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { getErrorMessage } from '../../common/error-message';
import {
  EGRESS_GATEWAYS,
  type EgressGatewayDevice,
  type EgressGatewaysPort,
} from '../../egress-gateways/contracts/egress-gateways.port';
import { NetworkPolicyService } from '../../network-policy/services/network-policy.service';
import { ContainerWorkspacesRepository } from '../persistence/container-workspaces.repository';
import { WorkspaceTemplatesRepository } from '../persistence/workspace-templates.repository';
import { WorkspaceRuntimeService } from '../runtime/workspace-runtime.service';
import { WorkspaceChanges } from './workspace-changes';
import { gatewayDown } from './workspace-errors';
import { WorkspaceStatus } from './workspace-status';

/** Tells the egress gateways which workspaces use them, and follows what happens to a gateway. */
@Injectable()
export class WorkspaceEgressRoutesService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(WorkspaceEgressRoutesService.name);
  private unregister: (() => void)[] = [];

  constructor(
    private readonly rows: ContainerWorkspacesRepository,
    private readonly templates: WorkspaceTemplatesRepository,
    private readonly runtime: WorkspaceRuntimeService,
    private readonly policies: NetworkPolicyService,
    private readonly status: WorkspaceStatus,
    private readonly changes: WorkspaceChanges,
    @Inject(EGRESS_GATEWAYS)
    private readonly gateways: Pick<
      EgressGatewaysPort,
      'describeGateways' | 'registerRoutedDevices' | 'registerRouteReapplier'
    >,
  ) {}

  onModuleInit() {
    this.unregister = [
      this.gateways.registerRouteReapplier((gatewayId) =>
        this.reapply(gatewayId),
      ),
      this.gateways.registerRoutedDevices({
        listRouted: (gatewayId) => this.listRouted(gatewayId),
        countRouted: () => this.countRouted(),
        // Automations restore only the routes of Android devices.
        findDevices: () => Promise.resolve([]),
        routeChanged: (gatewayId) => this.routeChanged(gatewayId),
      }),
    ];
  }

  onModuleDestroy() {
    for (const unregister of this.unregister) unregister();
    this.unregister = [];
  }

  /**
   * What keeps a gateway from being deleted: the running workspaces, and the
   * templates, whose next start needs it. The features are kept on by the
   * running ones alone: without them a template only refuses to start.
   */
  private async listRouted(gatewayId?: string): Promise<EgressGatewayDevice[]> {
    const running = await this.rows.listRouted(gatewayId);
    const templates =
      gatewayId === undefined ? [] : await this.templates.listRouted(gatewayId);
    return [
      ...running.map(({ id, name }) => ({
        id,
        name,
        kind: 'container' as const,
      })),
      ...templates.map(({ id, name }) => ({
        id,
        name,
        kind: 'workspace' as const,
      })),
    ];
  }

  private async countRouted() {
    const counts = new Map<string, number>();
    const users = [
      ...(await this.rows.listRouted()),
      ...(await this.templates.listRouted()),
    ];
    for (const { egressGatewayId } of users)
      if (egressGatewayId !== null)
        counts.set(egressGatewayId, (counts.get(egressGatewayId) ?? 0) + 1);
    return counts;
  }

  /** Shows on the running workspaces whether their gateway lets them out. */
  private async routeChanged(gatewayId: string) {
    const known = await this.gateways.describeGateways([gatewayId]);
    const state = known.get(gatewayId)?.state;
    // It does so for a moment at each restart of Rebroid too.
    if (state === 'reconnecting') return;
    for (const row of await this.rows.listRouted(gatewayId)) {
      const { id } = row;
      if (state === 'connected') {
        if (!this.status.clearProblem(id, gatewayDown.code)) continue;
      } else {
        // A start finds out by itself, and another problem says more.
        if (this.status.operation(id) || this.status.problem(id)) continue;
        this.status.setProblem(id, gatewayDown);
      }
      await this.changes.publish(id);
    }
  }

  /**
   * Installs the policies of the gateway's running workspaces again, after its
   * network or address changed. The firewall may refuse one while others still
   * have the old address; a complete snapshot then moves them all together.
   */
  private async reapply(gatewayId: string) {
    const failed: string[] = [];
    for (const { id } of await this.rows.listRouted(gatewayId)) {
      const change = this.status.operation(id);
      // A start may already have read the old address, and may still download for minutes.
      if (change) void change.done.then(() => this.renew(id, gatewayId));
      else if (!(await this.renew(id, gatewayId))) failed.push(id);
    }
    if (failed.length === 0) return;
    await this.policies.reconcile(Date.now());
    for (const id of failed) await this.renew(id, gatewayId);
  }

  /** False when the firewall kept the rules from before. Never rejects. */
  private async renew(id: string, gatewayId: string) {
    try {
      const row = await this.rows.find(id);
      if (
        row?.egressGatewayId !== gatewayId ||
        row.desiredState !== 'running' ||
        row.reservation !== null
      )
        return true;
      return await this.runtime.renewPolicy(row);
    } catch (error) {
      this.logger.warn(
        `Could not renew the egress route of container workspace ${id}: ${getErrorMessage(error)}`,
      );
      return false;
    }
  }
}
