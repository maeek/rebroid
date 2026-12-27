import { Inject, Injectable } from '@nestjs/common';
import { remoteDesktopLimits } from '@rebroid/core/contracts/remote-desktop-values';
import {
  type CreateRemoteDesktop,
  readRemoteDesktopOptions,
  type RemoteDesktop as RemoteDesktopView,
  type RemoteDesktopIdentity,
  type RemoteDesktops,
  type UpdateRemoteDesktop,
} from '@rebroid/core/contracts/remote-desktops';
import { machineColorOf } from '@rebroid/core/machines/colors';
import { randomUUID } from 'node:crypto';
import {
  SAVED_SIGN_INS,
  type SavedSignInsPort,
} from '../../saved-sign-ins/contracts/saved-sign-ins.port';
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
    @Inject(SAVED_SIGN_INS) private readonly signIns: SavedSignInsPort,
  ) {}

  async list(caller: Caller): Promise<RemoteDesktops> {
    const rows = await this.rows.list(caller);
    const used = await this.signIns.usedAt(caller.userId, rows);
    return {
      remoteDesktops: rows.map((row) => this.viewOf(row, used)),
      available: this.relay.installed,
    };
  }

  async get(caller: Caller, id: string): Promise<RemoteDesktopView> {
    return this.viewFor(caller, await this.find(caller, id));
  }

  async create(
    caller: Caller,
    { signInId, color = null, ...request }: CreateRemoteDesktop,
  ): Promise<RemoteDesktopView> {
    const { userId } = caller;
    await this.signIns.assertOwned(userId, signInId);
    const now = new Date();
    const row: RemoteDesktop = {
      ...request,
      color,
      id: randomUUID(),
      ownerUserId: userId,
      identity: null,
      lastOpenedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    if (!(await this.rows.insertWithin(remoteDesktopLimits.perAccount, row)))
      throw remoteDesktopLimitReached();
    await this.signIns.use(userId, row, signInId);
    return this.viewFor(caller, row);
  }

  /** With another protocol, host or port it is another computer: its sessions end, and so does the trust in it. No sign-in is used there but the one that this caller chose now. */
  async update(
    caller: Caller,
    id: string,
    { signInId, ...request }: UpdateRemoteDesktop,
  ): Promise<RemoteDesktopView> {
    await this.signIns.assertOwned(caller.userId, signInId);
    const changed = await this.rows.update(caller, id, request);
    if (!changed) throw remoteDesktopNotFound();
    const { before, after } = changed;
    if (!isSameEndpoint(before, after)) this.letGo(before);
    await this.signIns.use(caller.userId, after, signInId);
    return this.viewFor(caller, after);
  }

  async remove(caller: Caller, id: string): Promise<void> {
    const row = await this.find(caller, id);
    await this.rows.delete(id);
    this.letGo(row);
    await this.signIns.forget([id]);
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

  /** Deletes the remote desktops and the saved sign-ins of deleted accounts. Returns how many remote desktops. */
  async removeOwners(ownerUserIds: readonly string[]): Promise<number> {
    this.sessions.revokeForUsers(ownerUserIds);
    const rows = await this.rows.deleteOwned(ownerUserIds);
    for (const row of rows) this.letGo(row);
    await this.signIns.forget(rows.map(({ id }) => id));
    await this.signIns.removeOwners(ownerUserIds);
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

  private async viewFor(
    { userId }: Caller,
    row: RemoteDesktop,
  ): Promise<RemoteDesktopView> {
    return this.viewOf(row, await this.signIns.usedAt(userId, [row]));
  }

  private viewOf(
    row: RemoteDesktop,
    usedSignIns: ReadonlyMap<string, string>,
  ): RemoteDesktopView {
    return {
      id: row.id,
      name: row.name,
      color: machineColorOf(row.color),
      protocol: row.protocol,
      host: row.host,
      port: row.port,
      ownerUserId: row.ownerUserId,
      username: row.username,
      options: readRemoteDesktopOptions(row.options),
      signInId: usedSignIns.get(row.id) ?? null,
      identity: this.identities.viewOf(row),
      lastOpenedAt: row.lastOpenedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
