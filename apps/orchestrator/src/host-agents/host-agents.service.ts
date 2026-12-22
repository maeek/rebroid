import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createAgentLink,
  createEnrolmentToken,
  type AgentLink,
  type AgentLog,
  type AgentStatus,
  type Authority,
  type NewAgentCheck,
} from '@rebroid/agent-protocol';
import { getErrorMessage } from '../common/error-message';
import { SerialQueue } from '../common/serial-queue';
import {
  AgentAuthorityService,
  type StoredAuthority,
} from './agent-authority.service';
import type {
  ConnectedAgent,
  HostAgentsPort,
  OpenEnrolment,
} from './contracts/host-agents.port';
import { HostAgentMetrics } from './host-agent-metrics';
import { HostAgentsRepository } from './persistence/host-agents.repository';

const tokenLifetimeMs = 60 * 60 * 1000;

interface AcceptedHost {
  hostId: string;
  listener: (status: AgentStatus) => void;
  checkNewAgent: NewAgentCheck | undefined;
  /** What the listener heard last. */
  status: AgentStatus | null;
  /** Takes the host back from the link that has it. */
  leave: (() => void) | null;
}

const withPort = (address: string, port: number) => {
  const url = new URL(`tcp://${address}`);
  return `${url.hostname}:${url.port || port}`;
};

const agentLog = (logger: Logger): AgentLog => {
  const line = (message: string, fields: Record<string, unknown> = {}) =>
    [
      message,
      ...Object.entries(fields).map(
        ([key, value]) => `${key}=${String(value)}`,
      ),
    ].join(' ');
  return {
    debug: (message, fields) => logger.debug(line(message, fields)),
    info: (message, fields) => logger.log(line(message, fields)),
    warn: (message, fields) => logger.warn(line(message, fields)),
    error: (message, fields) => logger.error(line(message, fields)),
  };
};

/**
 * Lets the agents of the accepted hosts in.
 *
 * Without an authority no agent can connect, so there is no listener then: it
 * opens with the first accepted host once a host was given a token, and closes
 * when the last such host is removed. Until there is a link, this service
 * answers for it.
 */
@Injectable()
export class HostAgentsService
  implements HostAgentsPort, OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(HostAgentsService.name);
  private readonly hosts = new Map<string, AcceptedHost>();
  private readonly enrolments = new Map<string, OpenEnrolment>();
  /** The authority changes one step at a time. */
  private readonly queue = new SerialQueue();
  private authority: StoredAuthority = 'none';
  private link: AgentLink | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly authorities: AgentAuthorityService,
    private readonly repository: HostAgentsRepository,
    private readonly metrics: HostAgentMetrics,
  ) {}

  onModuleInit(): Promise<void> {
    return this.queue.run(async () => {
      // One is left over when Rebroid stopped between removing the last agent host and dropping it.
      const none = await this.authorities.dropUnused();
      for (const hostId of await this.repository.openEnrolments()) {
        this.enrolments.set(hostId, { refusal: null });
      }
      if (!none) await this.use(await this.authorities.load());
    });
  }

  onModuleDestroy(): Promise<void> {
    return this.close();
  }

  close(): Promise<void> {
    return this.queue.run(async () => {
      await this.link?.close();
    });
  }

  accept(
    hostId: string,
    listener: (status: AgentStatus) => void,
    checkNewAgent?: NewAgentCheck,
  ): () => void {
    let host = this.hosts.get(hostId);
    if (host) {
      host.listener = listener;
      host.checkNewAgent = checkNewAgent;
      if (host.status) listener(host.status);
    } else {
      host = { hostId, listener, checkNewAgent, status: null, leave: null };
      this.hosts.set(hostId, host);
      this.join(host);
    }
    const accepted = host;
    return () => {
      if (this.hosts.get(hostId) !== accepted) return;
      if (accepted.listener !== listener) return;
      this.hosts.delete(hostId);
      accepted.leave?.();
      accepted.leave = null;
    };
  }

  connectedAgent(hostId: string): ConnectedAgent | null {
    const status = this.hosts.get(hostId)?.status;
    if (status?.status !== 'connected') return null;
    const { session, duplicate } = status;
    return { version: session.version, address: session.address, duplicate };
  }

  openEnrolment(hostId: string): OpenEnrolment | null {
    return this.enrolments.get(hostId) ?? null;
  }

  issueToken(hostId: string, address: string) {
    const reachable = withPort(
      address,
      this.config.getOrThrow('app.hostAgents.publicPort'),
    );
    const tokenOf = ({ fingerprint }: Authority) => {
      const { token, secretHash } = createEnrolmentToken({
        address: reachable,
        fingerprint,
      });
      const expiresAt = new Date(Date.now() + tokenLifetimeMs);
      return { token, stored: { hostId, secretHash, expiresAt } };
    };
    const issue = async (authority: Authority) => {
      const { token, stored } = tokenOf(authority);
      await this.repository.storeToken(stored);
      this.enrolments.set(hostId, { refusal: null });
      this.link?.refresh(hostId);
      return { token, expiresAt: stored.expiresAt };
    };
    return this.queue.run(async () => {
      if (typeof this.authority !== 'string') return issue(this.authority);
      const { authority, sealed } = await this.authorities.make();
      // Making one takes the keyring, which may have been away at the start.
      const known = await this.authorities.load();
      if (typeof known !== 'string') {
        await this.use(known);
        return issue(known);
      }
      const { token, stored } = tokenOf(authority);
      await this.repository.replaceAuthority(sealed, stored);
      this.enrolments.clear();
      this.enrolments.set(hostId, { refusal: null });
      await this.use(authority);
      return { token, expiresAt: stored.expiresAt };
    });
  }

  hostRemoved(hostId: string): Promise<void> {
    return this.queue.run(async () => {
      this.enrolments.delete(hostId);
      this.link?.refresh(hostId);
      if (this.authority !== 'none' && (await this.authorities.dropUnused())) {
        await this.use('none');
      }
    });
  }

  /** Moves the accepted hosts to the link of another authority, or of none. */
  private async use(authority: StoredAuthority) {
    const previous = this.link;
    this.link = null;
    this.authority = authority;
    await previous?.close();
    for (const host of this.hosts.values()) this.join(host);
  }

  private join(host: AcceptedHost) {
    host.leave?.();
    host.leave = null;
    const tell = (status: AgentStatus) => {
      host.status = status;
      host.listener(status);
    };
    if (typeof this.authority === 'string') {
      tell({
        status: this.authority === 'none' ? 'not-enrolled' : 'link-unavailable',
      });
      return;
    }
    this.link ??= this.openLink(this.authority);
    host.leave = this.link.accept(
      host.hostId,
      tell,
      async (session) => (await host.checkNewAgent?.(session)) ?? null,
    );
  }

  private openLink(authority: Authority): AgentLink {
    const link = createAgentLink({
      authority,
      directory: {
        find: (hostId) => this.repository.find(hostId),
        claimToken: (secretHash, keyHash) =>
          this.repository.claimToken(secretHash, keyHash),
        promote: async (hostId, keyHash) => {
          const isPromoted = await this.repository.promote(hostId, keyHash);
          if (isPromoted) this.enrolments.delete(hostId);
          return isPromoted;
        },
      },
      log: agentLog(this.logger),
      observer: {
        call: (...call) => this.metrics.call(...call),
        refused: (reason) => this.metrics.refused(reason),
        newAgentRefused: (hostId, refusal) => {
          if (this.enrolments.has(hostId)) {
            this.enrolments.set(hostId, { refusal });
          }
        },
      },
    });
    const host = this.config.getOrThrow<string>('app.hostAgents.bindHost');
    const port = this.config.getOrThrow<number>('app.hostAgents.port');
    link.listen({ host, port }).then(
      (listening) =>
        this.logger.log(
          `Listening for host agents on ${host}:${listening.port}.`,
        ),
      (error: unknown) =>
        this.logger.warn(
          `The listener for host agents did not open: ${getErrorMessage(error)}`,
        ),
    );
    return link;
  }
}
