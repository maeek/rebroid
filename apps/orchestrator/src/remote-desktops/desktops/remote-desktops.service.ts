import { Inject, Injectable } from '@nestjs/common';
import { remoteDesktopLimits } from '@rebroid/core/contracts/remote-desktop-values';
import type {
  CreateRemoteDesktop,
  RemoteDesktop as RemoteDesktopView,
  RemoteDesktopIdentity,
  RemoteDesktops,
  UpdateRemoteDesktop,
} from '@rebroid/core/contracts/remote-desktops';
import { randomUUID } from 'node:crypto';
import {
  STREAM_RELAY,
  type StreamRelayPort,
} from '../../stream-relay/contracts/stream-relay.port';
import {
  isSameEndpoint,
  type RemoteDesktop,
} from '../persistence/remote-desktop.entity';
import { RemoteDesktopsRepository } from '../persistence/remote-desktops.repository';
import type { Caller } from '../scope/caller';
import { RemoteDesktopSessionsService } from '../sessions/remote-desktop-sessions.service';
import {
  remoteDesktopLimitReached,
  remoteDesktopNotFound,
  remoteIdentityNotOffered,
} from './remote-desktop-errors';
import { RemoteDesktopIdentities } from './remote-desktop-identities';

/** The remote desktops that people save. Everything outside the caller's scope is not found. */
@Injectable()
export class RemoteDesktopsService {
  constructor(
    private readonly rows: RemoteDesktopsRepository,
    private readonly identities: RemoteDesktopIdentities,
    private readonly sessions: RemoteDesktopSessionsService,
    @Inject(STREAM_RELAY)
    private readonly relay: Pick<StreamRelayPort, 'installed'>,
  ) {}

  async list(caller: Caller): Promise<RemoteDesktops> {
    const rows = await this.rows.list(caller);
    return {
      remoteDesktops: rows.map((row) => this.viewOf(row)),
      available: this.relay.installed,
    };
  }

  async get(caller: Caller, id: string): Promise<RemoteDesktopView> {
    return this.viewOf(await this.find(caller, id));
  }

  async create(
    { userId }: Caller,
    request: CreateRemoteDesktop,
  ): Promise<RemoteDesktopView> {
    const now = new Date();
    const row: RemoteDesktop = {
      ...request,
      id: randomUUID(),
      ownerUserId: userId,
      identity: null,
      lastOpenedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    if (!(await this.rows.insertWithin(remoteDesktopLimits.perAccount, row)))
      throw remoteDesktopLimitReached();
    return this.viewOf(row);
  }

  /** With another protocol, host or port it is another computer: its sessions end, and so does the trust in it. */
  async update(
    caller: Caller,
    id: string,
    request: UpdateRemoteDesktop,
  ): Promise<RemoteDesktopView> {
    const changed = await this.rows.update(caller, id, request);
    if (!changed) throw remoteDesktopNotFound();
    const { before, after } = changed;
    if (!isSameEndpoint(before, after)) this.letGo(before);
    return this.viewOf(after);
  }

  async remove(caller: Caller, id: string): Promise<void> {
    const row = await this.find(caller, id);
    await this.rows.delete(id);
    this.letGo(row);
  }

  /** Trusts a certificate or host key that the computer offered in the last minutes, and no other. */
  async trust(
    caller: Caller,
    id: string,
    fingerprint: string,
  ): Promise<RemoteDesktopIdentity> {
    const identity = this.identities.of(await this.find(caller, id));
    if (!(await identity.trust(fingerprint))) throw remoteIdentityNotOffered();
    return identity.view();
  }

  /** Deletes the remote desktops of deleted accounts. Returns how many. */
  async removeOwners(ownerUserIds: readonly string[]): Promise<number> {
    this.sessions.revokeForUsers(ownerUserIds);
    const rows = await this.rows.deleteOwned(ownerUserIds);
    for (const row of rows) this.letGo(row);
    return rows.length;
  }

  private async find(caller: Caller, id: string): Promise<RemoteDesktop> {
    const row = await this.rows.findVisible(caller, id);
    if (!row) throw remoteDesktopNotFound();
    return row;
  }

  /** Nothing may use the computer of this row any more. */
  private letGo(row: RemoteDesktop) {
    this.sessions.closeForDesktop(row.id);
    this.identities.forget(row);
  }

  private viewOf(row: RemoteDesktop): RemoteDesktopView {
    return {
      id: row.id,
      name: row.name,
      protocol: row.protocol,
      host: row.host,
      port: row.port,
      ownerUserId: row.ownerUserId,
      identity: this.identities.viewOf(row),
      lastOpenedAt: row.lastOpenedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
