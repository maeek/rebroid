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
  type AgentAccess,
  type AgentLink,
  type AgentLog,
  type AgentSession,
  type AgentStatus,
  type AgentWebSocket,
  type Authority,
  type NewAgentCheck,
  type NewAgentProblem,
} from '@rebroid/agent-protocol';
import { getErrorMessage } from '../common/error-message';
import { SerialQueue } from '../common/serial-queue';
import { AGENTS_FEATURE } from '../feature-flags/feature-flag.registry';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import {
  AgentAuthorityService,
  type StoredAuthority,
} from './agent-authority.service';
import { compatibilityOf } from './compatibility/agent-compatibility';
import type {
  AgentHostRecord,
  ConnectedAgent,
  HostAgentsPort,
  OpenEnrolment,
} from './contracts/host-agents.port';
import { HostAgentMetrics } from './host-agent-metrics';
import { HostAgentsRepository } from './persistence/host-agents.repository';

const tokenLifetimeMs = 60 * 60 * 1000;

interface Consumer {
  listener: (status: AgentStatus) => void;
  checkNewAgent: NewAgentCheck | undefined;
}

interface AcceptedHost {
  hostId: string;
  /** Who follows the host's agent, by name. */
  consumers: Map<string, Consumer>;
  /** What the consumers heard last. */
  status: AgentStatus | null;
  /** Takes the host back from the link that has it. */
  leave: (() => void) | null;
}

/** The origin an admin entered, whose scheme is https unless it says otherwise. */
const originOf = (address: string) =>
  new URL(/^https?:\/\//i.test(address) ? address : `https://${address}`)
    .origin;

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
 * Without an authority no agent can connect, so there is no link then: it is
 * made once a host was given a token, and closed when the last such host is
 * removed. Until there is one, this service answers for it.
 *
 * While the agents feature is off there are no hosts to follow, so nobody
 * accepts one. The link stays, because it tells the agents why they are turned
 * away: they then wait longer than one that finds nobody there.
 */
@Injectable()
export class HostAgentsService
  implements HostAgentsPort, OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(HostAgentsService.name);
  private readonly accepted = new Map<string, AcceptedHost>();
  private readonly enrolments = new Map<string, OpenEnrolment>();
  /** The authority changes one step at a time. */
  private readonly queue = new SerialQueue();
  private authority: StoredAuthority = 'none';
  private link: AgentLink | null = null;
  /** The hosts as they were read last. */
  private records: AgentHostRecord[] = [];
  private localName: string | null = null;
  /** What the agents said they serve since the start. It wins over what is stored. */
  private readonly services = new Map<string, readonly string[]>();
  /** One read of the hosts at a time, so that an older one never comes last. */
  private readonly reads = new SerialQueue();
  private readonly hostListeners = new Set<() => void>();
  /** The hosts as the listeners know them. */
  private toldHosts = '[]';
  private readonly rebroidVersion: string;

  constructor(
    private readonly authorities: AgentAuthorityService,
    private readonly repository: HostAgentsRepository,
    private readonly metrics: HostAgentMetrics,
    private readonly features: FeatureFlagsService,
    config: ConfigService,
  ) {
    this.rebroidVersion = config.get<string>('app.rebroidVersion') || 'dev';
  }

  onModuleInit(): Promise<void> {
    return this.queue.run(async () => {
      await this.hostsChanged();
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

  accept(...args: Parameters<AgentAccess['accept']>): () => void {
    return this.acceptAs('', ...args);
  }

  consumer(name: string): AgentAccess {
    return { accept: (...args) => this.acceptAs(name, ...args) };
  }

  hosts(): AgentHostRecord[] {
    if (!this.features.isEnabled(AGENTS_FEATURE)) return [];
    return this.records.map((record) => ({
      ...record,
      services: this.services.get(record.id) ?? record.services,
    }));
  }

  localHostName(): string | null {
    return this.localName;
  }

  subscribeHosts(listener: () => void): () => void {
    this.hostListeners.add(listener);
    return () => {
      this.hostListeners.delete(listener);
    };
  }

  hostsChanged(): Promise<void> {
    return this.reads.run(async () => {
      this.records = await this.repository.hosts();
      this.localName = await this.repository.localHostName();
      const ids = new Set(this.records.map(({ id }) => id));
      for (const id of this.services.keys()) {
        if (!ids.has(id)) this.services.delete(id);
      }
      this.tellHosts();
    });
  }

  /** Whether a WebSocket of an agent has anywhere to go. */
  get takesAgents(): boolean {
    return this.link !== null;
  }

  receive(webSocket: AgentWebSocket, address: string): void {
    if (this.link) this.link.receive(webSocket, address);
    else webSocket.terminate();
  }

  connectedAgent(hostId: string): ConnectedAgent | null {
    const status = this.accepted.get(hostId)?.status;
    if (status?.status !== 'connected') return null;
    const { session, duplicate } = status;
    const { version, address, services } = session;
    const compatibility = compatibilityOf(session, this.rebroidVersion);
    return { version, address, duplicate, services, compatibility };
  }

  openEnrolment(hostId: string): OpenEnrolment | null {
    return this.enrolments.get(hostId) ?? null;
  }

  issueToken(hostId: string, address: string) {
    const tokenOf = ({ fingerprint }: Authority) => {
      const { token, secretHash } = createEnrolmentToken({
        address: originOf(address),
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
      const host = this.accepted.get(hostId);
      if (host) {
        this.release(host);
        this.tell(host, { status: 'not-enrolled' });
      }
      if (this.authority !== 'none' && (await this.authorities.dropUnused())) {
        await this.use('none');
      }
      await this.hostsChanged();
    });
  }

  /** Moves the accepted hosts to the link of another authority, or of none. */
  private async use(authority: StoredAuthority) {
    const previous = this.link;
    this.link = null;
    this.authority = authority;
    await previous?.close();
    if (typeof authority !== 'string') this.link = this.openLink(authority);
    for (const host of this.accepted.values()) this.join(host);
  }

  private acceptAs(
    name: string,
    hostId: string,
    listener: (status: AgentStatus) => void,
    checkNewAgent?: NewAgentCheck,
  ): () => void {
    const consumer: Consumer = { listener, checkNewAgent };
    let host = this.accepted.get(hostId);
    if (host) {
      host.consumers.set(name, consumer);
      if (host.status) this.hear(host, consumer, host.status);
    } else {
      const consumers = new Map([[name, consumer]]);
      host = { hostId, consumers, status: null, leave: null };
      this.accepted.set(hostId, host);
      this.join(host);
    }
    const followed = host;
    return () => {
      if (this.accepted.get(hostId) !== followed) return;
      if (followed.consumers.get(name) !== consumer) return;
      followed.consumers.delete(name);
      if (followed.consumers.size === 0) this.release(followed);
    };
  }

  /** Lets the host's agent in no longer. Its consumers hear nothing of it. */
  private release(host: AcceptedHost) {
    this.accepted.delete(host.hostId);
    host.leave?.();
    host.leave = null;
  }

  private join(host: AcceptedHost) {
    host.leave?.();
    host.leave = null;
    if (typeof this.authority === 'string') {
      this.tell(host, {
        status: this.authority === 'none' ? 'not-enrolled' : 'link-unavailable',
      });
      return;
    }
    // While the link is replaced there is none, and the new one takes every host.
    if (!this.link) return;
    host.leave = this.link.accept(
      host.hostId,
      (status) => this.tell(host, status),
      (session) => this.problemOf(host, session),
    );
  }

  private tell(host: AcceptedHost, status: AgentStatus) {
    host.status = status;
    if (status.status === 'connected') {
      void this.noteServices(host.hostId, status.session.services);
    }
    // One that joins while the others are told hears the status as it joins.
    for (const [name, consumer] of [...host.consumers]) {
      if (host.consumers.get(name) === consumer) {
        this.hear(host, consumer, status);
      }
    }
  }

  private hear(
    { hostId }: AcceptedHost,
    { listener }: Consumer,
    status: AgentStatus,
  ) {
    try {
      listener(status);
    } catch (error) {
      this.logger.error(
        `A listener for the agent of host ${hostId} failed: ${getErrorMessage(error)}`,
      );
    }
  }

  /** The first reason a consumer has against a new agent of the host. */
  private async problemOf(
    host: AcceptedHost,
    session: AgentSession,
  ): Promise<NewAgentProblem | null> {
    for (const { checkNewAgent } of host.consumers.values()) {
      const problem = await checkNewAgent?.(session);
      if (problem) return problem;
    }
    return null;
  }

  private async noteServices(hostId: string, services: readonly string[]) {
    this.services.set(hostId, services);
    try {
      await this.repository.storeServices(hostId, services);
    } catch (error) {
      this.logger.error(
        `Could not store what the agent of host ${hostId} serves: ${getErrorMessage(error)}`,
      );
    }
    this.tellHosts();
  }

  private tellHosts() {
    const hosts = JSON.stringify(this.hosts());
    if (hosts === this.toldHosts) return;
    this.toldHosts = hosts;
    for (const listener of [...this.hostListeners]) {
      try {
        listener();
      } catch (error) {
        this.logger.error(
          `A listener for the agent hosts failed: ${getErrorMessage(error)}`,
        );
      }
    }
  }

  private openLink(authority: Authority): AgentLink {
    return createAgentLink({
      authority,
      directory: {
        find: (hostId) => this.repository.find(hostId),
        claimToken: (secretHash, keyHash) =>
          this.repository.claimToken(secretHash, keyHash),
        promote: async (hostId, keyHash) => {
          const isPromoted = await this.repository.promote(hostId, keyHash);
          if (!isPromoted) return false;
          this.enrolments.delete(hostId);
          // The agent has the host by now, whether it can be read or not.
          await this.hostsChanged().catch((error: unknown) =>
            this.logger.error(
              `Could not read the agent hosts: ${getErrorMessage(error)}`,
            ),
          );
          return true;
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
  }
}
