import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { AgentDirectory } from '@rebroid/agent-protocol';
import { IsNull, Not, type EntityManager, type Repository } from 'typeorm';
import type { AgentHostRecord } from '../contracts/host-agents.port';
import { AgentAuthority } from './agent-authority.entity';
import { HostAgent } from './host-agent.entity';

/** How long after its token expired a key that used it may still connect for the first time. */
const claimedKeyGraceMs = 10 * 60 * 1000;

const noEnrolment = {
  enrolmentTokenHash: null,
  enrolmentExpiresAt: null,
  enrolmentKeyHash: null,
};

export type SealedAuthority = Pick<
  AgentAuthority,
  'certificate' | 'sealedPrivateKey'
>;

export interface EnrolmentToken {
  hostId: string;
  secretHash: string;
  expiresAt: Date;
}

const storeToken = (
  manager: EntityManager,
  { hostId, secretHash, expiresAt }: EnrolmentToken,
) =>
  manager.upsert(
    HostAgent,
    {
      hostId,
      enrolmentTokenHash: secretHash,
      enrolmentExpiresAt: expiresAt,
      enrolmentKeyHash: null,
    },
    ['hostId'],
  );

/** The agents' authority and the keys and tokens it has given out. */
@Injectable()
export class HostAgentsRepository implements AgentDirectory {
  private readonly logger = new Logger(HostAgentsRepository.name);

  constructor(
    @InjectRepository(HostAgent)
    private readonly agents: Repository<HostAgent>,
  ) {}

  get manager(): EntityManager {
    return this.agents.manager;
  }

  // ---- the authority ----

  authority(): Promise<AgentAuthority | null> {
    return this.manager.findOneBy(AgentAuthority, { id: 1 });
  }

  /** Starts over with a new authority: no agent keeps its key, and only `token` is open. */
  replaceAuthority(
    authority: SealedAuthority,
    token: EnrolmentToken,
  ): Promise<void> {
    return this.manager.transaction(async (manager) => {
      await manager.deleteAll(HostAgent);
      await manager.deleteAll(AgentAuthority);
      await manager.insert(AgentAuthority, { id: 1, ...authority });
      await storeToken(manager, token);
    });
  }

  /** The authority lives as long as a host was given a token. */
  async dropUnusedAuthority(): Promise<void> {
    await this.manager.query(
      'DELETE FROM agent_authority WHERE NOT EXISTS (SELECT 1 FROM host_agents)',
    );
  }

  // ---- the agents ----

  async storeToken(token: EnrolmentToken): Promise<void> {
    await storeToken(this.manager, token);
  }

  async find(hostId: string) {
    const agent = await this.agents.findOneBy({ hostId });
    if (!agent) return null;
    const claimEnds =
      (agent.enrolmentExpiresAt?.getTime() ?? 0) + claimedKeyGraceMs;
    return {
      keyHash: agent.keyHash,
      enrolmentKeyHash: Date.now() < claimEnds ? agent.enrolmentKeyHash : null,
    };
  }

  claimToken(secretHash: string, keyHash: string) {
    return this.manager.transaction(async (manager) => {
      const agent = await manager.findOneBy(HostAgent, {
        enrolmentTokenHash: secretHash,
      });
      if (!agent) {
        this.logger.warn('An agent used an unknown or spent enrolment token.');
        return null;
      }
      const { hostId, enrolmentExpiresAt, enrolmentKeyHash } = agent;
      if (!enrolmentExpiresAt || enrolmentExpiresAt.getTime() <= Date.now()) {
        this.logger.warn(
          `An agent used an expired enrolment token of host ${hostId}.`,
        );
        return null;
      }
      if (enrolmentKeyHash !== null && enrolmentKeyHash !== keyHash) {
        this.logger.warn(
          `A second agent used the enrolment token of host ${hostId}.`,
        );
        return null;
      }
      await manager.update(
        HostAgent,
        { hostId },
        { enrolmentKeyHash: keyHash },
      );
      return { hostId };
    });
  }

  /** The hosts with a token no agent has taken over with. */
  async openEnrolments(): Promise<string[]> {
    const agents = await this.agents.findBy({
      enrolmentTokenHash: Not(IsNull()),
    });
    return agents.map(({ hostId }) => hostId);
  }

  /** The hosts that have an agent. `libvirt_hosts` has their names. */
  async hosts(): Promise<AgentHostRecord[]> {
    const rows = await this.manager.query<
      Array<{
        id: string;
        name: string;
        enabled: number;
        docker: number;
        remoteDesktops: number;
        services: string | null;
      }>
    >(
      `SELECT host.id, host.name, host.enabled, host.docker, host.remoteDesktops, agent.services
       FROM libvirt_hosts host LEFT JOIN host_agents agent ON agent.hostId = host.id
       WHERE host.kind = 'agent'
       ORDER BY host.name, host.id`,
    );
    return rows.map(({ docker, remoteDesktops, services, ...host }) => ({
      id: host.id,
      name: host.name,
      enabled: Boolean(host.enabled),
      docker: Boolean(docker),
      remoteDesktops: Boolean(remoteDesktops),
      services: services === null ? null : (JSON.parse(services) as string[]),
    }));
  }

  /** What an administrator named Rebroid's own host. Null for the name it starts with. */
  async localHostName(): Promise<string | null> {
    const [host] = await this.manager.query<Array<{ name: string }>>(
      `SELECT name FROM libvirt_hosts WHERE kind = 'local' AND name <> 'This host'`,
    );
    return host?.name ?? null;
  }

  /** Writes only what differs: an agent says the same each time it connects. */
  async storeServices(
    hostId: string,
    services: readonly string[],
  ): Promise<void> {
    const names = JSON.stringify(services);
    await this.manager.query(
      'UPDATE host_agents SET services = ? WHERE hostId = ? AND services IS NOT ?',
      [names, hostId, names],
    );
  }

  /**
   * This also turns an SSH host into an agent host: it keeps its id, and with
   * it what belongs to its machines, and loses its address and keys.
   */
  promote(hostId: string, keyHash: string): Promise<boolean> {
    return this.manager.transaction(async (manager) => {
      const { affected } = await manager.update(
        HostAgent,
        { hostId, enrolmentKeyHash: keyHash },
        { keyHash, ...noEnrolment },
      );
      if (!affected) return false;
      await manager.query(
        `UPDATE libvirt_hosts
         SET kind = 'agent', address = NULL, port = NULL, username = NULL,
             pinnedFingerprint = NULL, publicKey = NULL, sealedPrivateKey = NULL,
             pendingPublicKey = NULL, pendingSealedPrivateKey = NULL,
             keyAuthorized = 0, updatedAt = datetime('now')
         WHERE id = ? AND kind = 'ssh'`,
        [hostId],
      );
      return true;
    });
  }
}
