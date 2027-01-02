import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { localHostId } from '@rebroid/core/contracts/host-values';
import type { EntityManager } from 'typeorm';
import { errorBody } from '../../common/errors/error-body';
import { ZONES, type ZonesPort } from '../../zones/contracts/zones.port';
import {
  workspaceAgentUnavailable,
  workspaceNeedsFirewall,
  workspaceServerRemoved,
  workspaceTemplateUnavailable,
  workspaceTemplateUnfit,
} from '../lifecycle/workspace-errors';
import type { ContainerWorkspace } from '../persistence/container-workspace.entity';
import { ContainerWorkspacesRepository } from '../persistence/container-workspaces.repository';
import type { WorkspaceTemplate } from '../persistence/workspace-template.entity';
import { WorkspaceTemplatesRepository } from '../persistence/workspace-templates.repository';
import type { WorkspaceNetwork } from '../runtime/workspace-policy';
import { WorkspaceRuntimeService } from '../runtime/workspace-runtime.service';
import type { Caller } from '../scope/caller';
import type { HostMemory } from './workspace-host';
import { agentReadMs, WorkspaceHosts } from './workspace-hosts.service';

/** What the hosts said before the transaction that admits a start, which must not wait for them. */
type HostAnswers = ReadonlyMap<
  string,
  { memory: HostMemory } | { failure: unknown }
>;

/** What a start is about: the template as it is in its transaction, and where the saved files are. */
interface PlacedStart {
  caller: Caller;
  template: Pick<WorkspaceTemplate, 'hostIds'>;
  /** The host that has the saved files, or null without any. */
  homeHostId: string | null;
  workspace: Pick<ContainerWorkspace, 'memoryMb'> & WorkspaceNetwork;
}

/** Why a host cannot take a start. The one that passes soonest is told first. */
interface Refusal {
  rank: 'memory' | 'firewall' | 'unavailable' | 'unfit';
  error: unknown;
}
const ranks: readonly Refusal['rank'][] = [
  'memory',
  'firewall',
  'unavailable',
  'unfit',
];

const notEnoughMemory = (neededMb: number, availableMb: number) =>
  new ConflictException(
    errorBody(
      'workspace_host_memory',
      `The container needs ${neededMb} MB of memory, and the server has ${availableMb} MB left.`,
      { retryable: true },
    ),
  );

/**
 * Where a workspace starts. The template says which hosts there are, and the
 * zones which of them the account may use. Saved files keep it where they are;
 * any other takes the host with the most free memory, at every start anew.
 */
@Injectable()
export class WorkspacePlacement {
  constructor(
    private readonly hosts: WorkspaceHosts,
    private readonly local: WorkspaceRuntimeService,
    private readonly templates: WorkspaceTemplatesRepository,
    private readonly workspaces: ContainerWorkspacesRepository,
    @Inject(ZONES)
    private readonly zones: Pick<ZonesPort, 'assertMayUse' | 'mayUse'>,
  ) {}

  /** Asks the hosts that a start may use how they are. It never fails. */
  async ask(
    caller: Caller,
    templateId: string | null,
    homeHostId: string | null = null,
  ): Promise<HostAnswers> {
    const template =
      templateId === null ? null : await this.templates.find(templateId);
    const ids = template ? this.hostsFor(template, homeHostId) : [];
    return new Map(
      await Promise.all(
        ids
          .filter((id) => this.zones.mayUse(caller, id))
          .map(async (id) => [id, await this.answerOf(id)] as const),
      ),
    );
  }

  /** The host to start on. Fails with why there is none. */
  async choose(
    manager: EntityManager,
    { caller, template, homeHostId, workspace }: PlacedStart,
    answers: HostAnswers,
  ): Promise<string> {
    const ids = this.hostsFor(template, homeHostId);
    if (ids.length === 0) throw this.nowhere(homeHostId);
    const usable = ids.filter((id) => this.zones.mayUse(caller, id));
    if (usable.length === 0) this.zones.assertMayUse(caller, ids[0]);
    const refusals: Refusal[] = [];
    let best: { id: string; availableMb: number } | null = null;
    for (const id of usable) {
      const refusal = this.refusalOf(id, workspace, answers);
      if (refusal) {
        refusals.push(refusal);
        continue;
      }
      const availableMb = await this.availableMb(manager, id, answers);
      if (workspace.memoryMb > availableMb)
        refusals.push({
          rank: 'memory',
          error: notEnoughMemory(workspace.memoryMb, availableMb),
        });
      else if (!best || availableMb > best.availableMb)
        best = { id, availableMb };
    }
    if (best) return best.id;
    for (const rank of ranks) {
      const refusal = refusals.find((each) => each.rank === rank);
      if (refusal) throw refusal.error;
    }
    throw workspaceTemplateUnfit();
  }

  /** Whether a start is refused everywhere because this server's firewall is missing. */
  firewallMissing(
    hostIds: readonly string[] | null,
    network?: WorkspaceNetwork,
  ) {
    return (
      this.local.firewallMissing(network) &&
      (Boolean(network?.egressGatewayId) ||
        !this.hostsOf(hostIds).some(
          (id) => id !== localHostId && this.hosts.stateOf(id) === 'ready',
        ))
    );
  }

  /** The hosts of a template that are still there. Null is every one. */
  private hostsOf(hostIds: readonly string[] | null): string[] {
    const offered = this.hosts.offered();
    return hostIds === null
      ? offered
      : hostIds.filter(
          (id) => offered.includes(id) || this.hosts.stateOf(id) !== 'removed',
        );
  }

  private hostsFor(
    { hostIds }: Pick<WorkspaceTemplate, 'hostIds'>,
    homeHostId: string | null,
  ): string[] {
    if (homeHostId === null) return this.hostsOf(hostIds);
    return hostIds === null || hostIds.includes(homeHostId) ? [homeHostId] : [];
  }

  private nowhere(homeHostId: string | null) {
    if (homeHostId === null)
      return workspaceTemplateUnfit(
        'None of the servers that the template runs on exists any more. An administrator can change the template.',
      );
    return this.hosts.stateOf(homeHostId) === 'removed'
      ? workspaceServerRemoved()
      : workspaceTemplateUnavailable(
          'The template no longer runs on the server that has the saved files.',
        );
  }

  private async answerOf(id: string) {
    try {
      const signal = AbortSignal.timeout(agentReadMs);
      return { memory: await this.hosts.of(id).memory(signal) };
    } catch (failure) {
      return { failure };
    }
  }

  private refusalOf(
    id: string,
    network: WorkspaceNetwork,
    answers: HostAnswers,
  ): Refusal | null {
    if (id === localHostId) {
      if (this.local.firewallMissing(network))
        return { rank: 'firewall', error: workspaceNeedsFirewall() };
    } else {
      if (network.egressGatewayId !== null)
        return {
          rank: 'unfit',
          error: workspaceTemplateUnfit(
            'Egress gateways are on the server of Rebroid alone, and the template does not run there.',
          ),
        };
      if (this.hosts.stateOf(id) !== 'removed' && !this.hosts.isOffered(id))
        return {
          rank: 'unavailable',
          error: workspaceAgentUnavailable(
            'The agent of the server, or its Docker, is turned off.',
          ),
        };
    }
    const answer = answers.get(id);
    if (answer && 'memory' in answer) return null;
    const error = answer?.failure ?? workspaceAgentUnavailable();
    return {
      rank: isFirewallMissing(error) ? 'firewall' : 'unavailable',
      error,
    };
  }

  /** Those that run may still take all the memory they were promised. */
  private async availableMb(
    manager: EntityManager,
    hostId: string,
    answers: HostAnswers,
  ) {
    const answer = answers.get(hostId);
    if (!answer || !('memory' in answer)) return 0;
    const { totalMb, freeMb } = answer.memory;
    const promised = await this.workspaces.runningTotals(manager, { hostId });
    return Math.max(
      0,
      Math.min(
        totalMb === null ? Infinity : totalMb - promised.memoryMb,
        freeMb ?? Infinity,
      ),
    );
  }
}

const isFirewallMissing = (error: unknown) =>
  error instanceof ConflictException &&
  (error.getResponse() as { code?: unknown }).code ===
    'workspace_needs_firewall';
