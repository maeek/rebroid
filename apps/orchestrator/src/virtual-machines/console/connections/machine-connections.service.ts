import { Inject, Injectable } from '@nestjs/common';
import { remoteDesktopLimits } from '@rebroid/core/contracts/remote-desktop-values';
import {
  readRemoteDesktopOptions,
  type RemoteDesktopIdentity,
} from '@rebroid/core/contracts/remote-desktops';
import type {
  MachineConnection,
  MachineConnections,
  SaveMachineConnection,
} from '@rebroid/core/virtual-machines/connections';
import {
  LIBVIRT_CONSOLE,
  LibvirtAdapterError,
  RDP_PORT,
  type HostId,
  type LibvirtConsolePort,
  type MachineRef,
} from '@rebroid/libvirt-adapter/contracts';
import { randomUUID } from 'node:crypto';
import type { Duplex } from 'node:stream';
import { ConsoleFailure } from '../../../console-sessions/console-failure';
import {
  OfferedIdentities,
  ServerIdentity,
} from '../../../console-sessions/server-identity';
import {
  LIBVIRT_HOSTS,
  type LibvirtHostsPort,
} from '../../../libvirt/contracts/libvirt-hosts.port';
import {
  SAVED_SIGN_INS,
  type SavedSignInsPort,
  type SignInConnection,
} from '../../../saved-sign-ins/contracts/saved-sign-ins.port';
import {
  STREAM_RELAY,
  StreamRelayError,
  type StreamRelayPort,
} from '../../../stream-relay/contracts/stream-relay.port';
import { InventoryReadModel } from '../../inventory/inventory-read-model.service';
import {
  isSameTarget,
  type ConnectionTarget,
} from '../../metadata/machine-metadata.rules';
import { MachineMetadataService } from '../../metadata/machine-metadata.service';
import type { StoredConnection } from '../../persistence/machine-metadata.entity';
import type { Caller } from '../../scope/caller';
import { guestFailureOf } from '../sessions/guest-failure';
import {
  connectionDuplicate,
  connectionIdentityNotOffered,
  connectionLimitReached,
  typedAddressUnavailable,
} from './connection-errors';

/** libvirt numbers its runs from 1, so a machine is never in this one. */
const noRun = 0;
/** How long a list waits for an agent to say whether it knows an operation. */
const agentAnswerMs = 3_000;
/** How long an answer other than yes holds, so that lists do not ask, or wait for, the agent each time. */
const agentRetryMs = 60_000;

/** Whether an agent opens a port of a guest. */
interface AgentAnswer {
  /** Another version is asked anew. */
  version: string;
  /** Shared by everybody who asks meanwhile. Never rejects. */
  answer: Promise<MachineConnections['foundAddresses']>;
  /** Null for as long as the agent has this version. */
  until: number | null;
}

/** Another protocol, address or port, or nothing any more. */
type ConnectionListener = (ref: MachineRef, connectionId: string) => void;

type Route = Pick<ConnectionTarget, 'protocol' | 'host' | 'port'>;

/** The connection as the saved sign-ins know it. Rows from before the options have none. */
export const signInConnectionOf = (
  connection: StoredConnection,
): SignInConnection => ({
  ...connection,
  options: connection.options ?? null,
});

/**
 * The remote desktops linked to a machine: more ways to see it beside its own
 * console. A typed address is reached from Rebroid's own server, through the
 * stream relay. Without one, the machine's host finds the address and connects.
 */
@Injectable()
export class MachineConnectionsService {
  /** The certificates and host keys that were refused, by connection and the computer it leads to. */
  private readonly offers = new OfferedIdentities();
  private readonly listeners = new Set<ConnectionListener>();
  private readonly agentAnswers = new Map<HostId, AgentAnswer>();

  constructor(
    private readonly model: InventoryReadModel,
    private readonly metadata: MachineMetadataService,
    @Inject(LIBVIRT_HOSTS) private readonly hosts: LibvirtHostsPort,
    @Inject(LIBVIRT_CONSOLE) private readonly consoles: LibvirtConsolePort,
    @Inject(STREAM_RELAY)
    private readonly relay: Pick<StreamRelayPort, 'installed' | 'openRemote'>,
    @Inject(SAVED_SIGN_INS) private readonly signIns: SavedSignInsPort,
  ) {}

  /** Calls the listener when a connection leads somewhere else, or is gone. Returns the way to stop. */
  subscribe(listener: ConnectionListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // ---- what is saved ----

  /** `NotFound` when the machine is outside the caller's scope, here and below. */
  async list(
    caller: Caller,
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachineConnections> {
    this.assertVisible(caller, ref);
    const foundAddresses = await this.foundAddressesOf(ref);
    signal?.throwIfAborted();
    const connections = this.metadata.connectionsOf(ref);
    const used = await this.signIns.usedAt(
      caller.userId,
      connections.map(signInConnectionOf),
    );
    return {
      connections: connections.map((connection) =>
        this.viewOf(ref, connection, used),
      ),
      typedAddresses: this.relay.installed,
      foundAddresses,
    };
  }

  async create(
    caller: Caller,
    ref: MachineRef,
    { signInId, ...input }: SaveMachineConnection,
  ): Promise<MachineConnection> {
    this.assertVisible(caller, ref);
    await this.signIns.assertOwned(caller.userId, signInId);
    await this.assertReachable(ref, input);
    const connection: StoredConnection = {
      ...input,
      id: randomUUID(),
      identity: null,
      createdAt: new Date().toISOString(),
    };
    await this.metadata.changeConnections(caller, ref, (connections) => {
      if (connections.length >= remoteDesktopLimits.perMachine) {
        throw connectionLimitReached();
      }
      return [...connections, connection];
    });
    await this.signIns.use(
      caller.userId,
      signInConnectionOf(connection),
      signInId,
    );
    return this.viewFor(caller, ref, connection);
  }

  /** Another protocol, address or port is another computer: its identity is forgotten, its sessions end, and no sign-in is used there but the one that this caller chose now. Another SSH command also takes back the sign-ins of the others. */
  async change(
    caller: Caller,
    ref: MachineRef,
    id: string,
    { signInId, ...input }: SaveMachineConnection,
  ): Promise<MachineConnection> {
    const known = this.get(caller, ref, id);
    await this.signIns.assertOwned(caller.userId, signInId);
    // A name can be changed also while the computer cannot be reached.
    if (!isSameTarget(known, { ...input, id })) {
      await this.assertReachable(ref, input);
    }
    const { before, after } = await this.replace(
      caller,
      ref,
      id,
      (connection) => {
        const changed = { ...connection, ...input };
        return isSameTarget(connection, changed)
          ? changed
          : { ...changed, identity: null };
      },
    );
    if (!after || !isSameTarget(before, after)) this.letGo(ref, before);
    const saved = after ?? before;
    await this.signIns.use(caller.userId, signInConnectionOf(saved), signInId);
    return this.viewFor(caller, ref, saved);
  }

  async remove(caller: Caller, ref: MachineRef, id: string): Promise<void> {
    const { before } = await this.replace(caller, ref, id, () => null);
    this.letGo(ref, before);
    await this.signIns.forget([id]);
  }

  /** The connection as it is now. */
  get(caller: Caller, ref: MachineRef, id: string): StoredConnection {
    this.assertVisible(caller, ref);
    const connection = this.metadata
      .connectionsOf(ref)
      .find((each) => each.id === id);
    if (!connection) throw new LibvirtAdapterError('NotFound');
    return connection;
  }

  private async replace(
    caller: Caller,
    ref: MachineRef,
    id: string,
    change: (connection: StoredConnection) => StoredConnection | null,
  ) {
    const changes: {
      before: StoredConnection;
      after: StoredConnection | null;
    }[] = [];
    await this.metadata.changeConnections(caller, ref, (connections) => {
      const before = connections.find((each) => each.id === id);
      // Unknown, or deleted before this write had its turn.
      if (!before) throw new LibvirtAdapterError('NotFound');
      const after = change(before);
      changes.push({ before, after });
      return connections.flatMap((each) => {
        if (each !== before) return [each];
        return after ? [after] : [];
      });
    });
    return changes[0];
  }

  /** Nothing may use the computer that the connection led to any more. */
  private letGo(ref: MachineRef, connection: StoredConnection) {
    this.offers.forget(offerKeyOf(ref, connection));
    for (const listener of [...this.listeners]) listener(ref, connection.id);
  }

  private async viewFor(
    { userId }: Caller,
    ref: MachineRef,
    connection: StoredConnection,
  ): Promise<MachineConnection> {
    const used = await this.signIns.usedAt(userId, [
      signInConnectionOf(connection),
    ]);
    return this.viewOf(ref, connection, used);
  }

  private viewOf(
    ref: MachineRef,
    connection: StoredConnection,
    usedSignIns: ReadonlyMap<string, string>,
  ): MachineConnection {
    const { id, name, protocol, host, port, identity, createdAt } = connection;
    return {
      id,
      name,
      protocol,
      host,
      port,
      username: connection.username ?? '',
      options: readRemoteDesktopOptions(connection.options),
      signInId: usedSignIns.get(id) ?? null,
      identity: {
        pinned: identity,
        offered: this.offers.get(offerKeyOf(ref, connection)),
      },
      createdAt,
    };
  }

  // ---- which computer answered ----

  /** What sessions check the computer with that the connection leads to. */
  identityOf(ref: MachineRef, target: ConnectionTarget): ServerIdentity {
    return new ServerIdentity(this.offers, offerKeyOf(ref, target), {
      read: () =>
        this.metadata
          .connectionsOf(ref)
          .find((each) => isSameTarget(each, target))?.identity ?? null,
      pinIfNone: (fingerprint) =>
        this.metadata.pinConnectionIdentity(ref, target, fingerprint),
      trust: async (fingerprint) => {
        const isTrusted = await this.metadata.trustConnectionIdentity(
          ref,
          target,
          fingerprint,
        );
        // Changed or deleted since it was read.
        if (!isTrusted) throw connectionIdentityNotOffered();
      },
    });
  }

  /** Trusts a certificate or host key that the computer offered in the last minutes, and no other. */
  async trust(
    caller: Caller,
    ref: MachineRef,
    id: string,
    fingerprint: string,
  ): Promise<RemoteDesktopIdentity> {
    const identity = this.identityOf(ref, this.get(caller, ref, id));
    if (!(await identity.trust(fingerprint))) {
      throw connectionIdentityNotOffered();
    }
    return identity.view();
  }

  // ---- the way there ----

  /**
   * Fails when nothing can connect this way: a typed address without the
   * relay, an address that the machine's host cannot find or connect to, and
   * the RDP that the machine's page offers anyway.
   */
  async assertReachable(
    ref: MachineRef,
    { protocol, host, port }: Route,
    signal?: AbortSignal,
  ): Promise<void> {
    if (host !== null) {
      if (!this.relay.installed) throw typedAddressUnavailable();
      return;
    }
    if (protocol === 'rdp' && port === RDP_PORT) throw connectionDuplicate();
    const foundAddresses = await this.foundAddressesOf(ref);
    signal?.throwIfAborted();
    if (foundAddresses === 'available') return;
    throw foundAddresses === 'agent-update-needed'
      ? new LibvirtAdapterError('Unsupported', undefined, 'agent_outdated')
      : new LibvirtAdapterError('Unsupported');
  }

  /** Connects to the computer. Fails with a `ConsoleFailure` when it is known why. */
  async open(
    ref: MachineRef,
    runId: number,
    { host, port }: ConnectionTarget,
    signal: AbortSignal,
  ): Promise<Duplex> {
    try {
      if (host !== null) {
        return await this.relay.openRemote(host, port, signal);
      }
      const { stream } = await this.consoles.openGuest(
        ref,
        runId,
        port,
        signal,
      );
      return stream;
    } catch (error) {
      if (!(error instanceof StreamRelayError)) throw guestFailureOf(error);
      if (error.code === 'target_refused') {
        throw new ConsoleFailure('remote_target_not_allowed');
      }
      throw error.code === 'busy' ? new ConsoleFailure('limit') : error;
    }
  }

  private async foundAddressesOf(
    ref: MachineRef,
  ): Promise<MachineConnections['foundAddresses']> {
    switch (this.model.hostStatus(ref.hostId).kind) {
      // A guest could claim the host's own address or one of its containers there, and nothing would tell.
      case 'ssh':
        return 'unsupported';
      case 'local':
        return this.relay.installed ? 'available' : 'unsupported';
      case 'agent':
        return this.agentAnswer(ref);
    }
  }

  /** What the agent of the machine's host said, asked at most once at a time. */
  private agentAnswer(
    ref: MachineRef,
  ): Promise<MachineConnections['foundAddresses']> {
    const { hostId } = ref;
    const version = this.hosts.list().find(({ id }) => id === hostId)
      ?.agent?.version;
    if (version === undefined) return Promise.resolve('available');
    const known = this.agentAnswers.get(hostId);
    if (
      known?.version === version &&
      (known.until === null || Date.now() < known.until)
    ) {
      return known.answer;
    }
    const asked: AgentAnswer = {
      version,
      until: Date.now() + agentRetryMs,
      answer: this.askAgent(ref).then(({ addresses, isKnown }) => {
        if (isKnown) asked.until = null;
        return addresses;
      }),
    };
    this.agentAnswers.set(hostId, asked);
    return asked.answer;
  }

  /**
   * An agent does not say which operations it knows. This asks for a run that
   * the machine is never in: an agent that knows the operation refuses that
   * before it connects anywhere. One that does not answer is given the benefit
   * of the doubt, because opening the session finds out. `isKnown` when the
   * agent has the operation.
   */
  private async askAgent(ref: MachineRef): Promise<{
    addresses: MachineConnections['foundAddresses'];
    isKnown: boolean;
  }> {
    try {
      const { stream } = await this.consoles.openGuest(
        ref,
        noRun,
        RDP_PORT,
        AbortSignal.timeout(agentAnswerMs),
      );
      stream.destroy();
      return { addresses: 'available', isKnown: true };
    } catch (error) {
      if (!(error instanceof LibvirtAdapterError)) {
        return { addresses: 'available', isKnown: false };
      }
      const { kind, reason } = error;
      if (kind === 'Unsupported') {
        return {
          addresses:
            reason === 'agent_outdated' ? 'agent-update-needed' : 'unsupported',
          isKnown: false,
        };
      }
      return {
        addresses: 'available',
        isKnown: kind === 'InvalidState' || kind === 'NotFound',
      };
    }
  }

  private assertVisible(caller: Caller, ref: MachineRef) {
    if (!this.model.isVisible(caller, ref)) {
      throw new LibvirtAdapterError('NotFound');
    }
  }
}

/** Names the computer and not only the connection, so that a session which outlives a change offers nothing for the new one. */
const offerKeyOf = (
  { hostId, uuid }: MachineRef,
  { id, protocol, host, port }: ConnectionTarget,
) => JSON.stringify([hostId, uuid, id, protocol, host, port]);
