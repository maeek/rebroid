import {
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { KeyboardLayoutId } from '@rebroid/rfb/keyboard';
import {
  LibvirtAdapterError,
  type HostId,
  type MachineRef,
} from '@rebroid/libvirt-adapter/contracts';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import type {
  HostReadStatus,
  InventoryReadEvent,
} from '../inventory/inventory-read-types';
import type { Caller } from '../scope/caller';
import type { StoredConnection } from '../persistence/machine-metadata.entity';
import {
  type ConnectionTarget,
  isSameTarget,
  type MachineAnnotation,
  type MachineRdpSettings,
  newRecord,
  normalizeDisplayName,
  normalizeNote,
  normalizeTags,
  parseColor,
  parseIcon,
  parseKeyboardLayout,
  parseRdpAddress,
  seen,
  storedKeyboardLayout,
  unseen,
} from './machine-metadata.rules';
import { MachineMetadataStore } from './machine-metadata.store';

const dayMs = 86_400_000;
const defaultOrphanGraceDays = 30;

const isLive = (host: HostReadStatus) =>
  host.state === 'connected' && host.available && !host.stale;

/**
 * Owner, tags, note, display name, icon, colour, RDP settings and linked remote desktops of machines, and what keeps the table honest.
 *
 * Writes need the machine in a connected snapshot (`HostUnavailable` while the
 * host is down, `NotFound` for a machine the host does not have or the caller
 * may not see) and tell the read model, so streams show the change.
 *
 * Orphan clock. A row records when a live snapshot last showed its machine
 * (`lastSeenAt`) and how long the machine has been missing from live
 * snapshots (`unseenMs`). Time counts only between the later of the row's last
 * count (`checkedAt`) and the moment its host's snapshot became live
 * (`liveSince`, kept in memory), up to `now`. So an unreachable, disabled or
 * removed host, a restart of the orchestrator and a host not yet read add
 * nothing. A count is made when a host's snapshot is built, when it stops
 * being live, when a machine disappears (its last sighting is that moment) and
 * on every sweep. A row on a removed host never counts; it is deleted once the
 * grace period has passed since its last count.
 *
 * Host removal. When a host is removed its rows are marked (`hostRemovedAt`)
 * and the machines are for administrators only, as machines without an owner
 * are; the owner stays on the row. Only a host that comes back with its id
 * clears the mark: the local host once it is configured again. An agent or SSH
 * host that is added again is a new host.
 */
@Injectable()
export class MachineMetadataService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MachineMetadataService.name);
  private readonly liveSince = new Map<HostId, Date>();
  private stop: (() => void) | null = null;

  constructor(
    @Inject(MachineMetadataStore) private readonly store: MachineMetadataStore,
    @Inject(InventoryReadModel) private readonly model: InventoryReadModel,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}

  onModuleInit() {
    const now = new Date();
    for (const hostId of this.model.liveHostIds()) {
      this.liveSince.set(hostId, now);
    }
    this.stop = this.model.subscribe((event) => this.observe(event));
  }

  onModuleDestroy() {
    this.stop?.();
    this.stop = null;
  }

  /** The grace period of the orphan cleanup, from the app config. */
  graceMs(): number {
    const days = this.config.get<number>('app.virtualMachines.orphanGraceDays');
    return (days ?? defaultOrphanGraceDays) * dayMs;
  }

  // ---- writes ----

  /**
   * Sets a machine's tags, note, display name, icon and colour. For its owner
   * or `all`. A field left out (undefined) stays as it is; null clears the
   * display name, the icon and the colour.
   */
  async updateMetadata(
    caller: Caller,
    ref: MachineRef,
    input: {
      tags?: readonly unknown[];
      note?: unknown;
      displayName?: unknown;
      icon?: unknown;
      color?: unknown;
    },
  ): Promise<MachineAnnotation> {
    const tags =
      input.tags === undefined ? undefined : normalizeTags(input.tags);
    const note =
      input.note === undefined ? undefined : normalizeNote(input.note);
    const displayName =
      input.displayName === undefined
        ? undefined
        : normalizeDisplayName(input.displayName);
    const icon = input.icon === undefined ? undefined : parseIcon(input.icon);
    const color =
      input.color === undefined ? undefined : parseColor(input.color);
    if (!this.model.isVisible(caller, ref)) {
      throw new LibvirtAdapterError('NotFound');
    }
    this.assertInLiveSnapshot(ref);
    const now = new Date();
    await this.store.update([ref], (current) => {
      const base = current ?? newRecord(ref.hostId, ref.uuid, now);
      return {
        ...base,
        tags: tags ?? base.tags,
        note: note ?? base.note,
        displayName: displayName === undefined ? base.displayName : displayName,
        icon: icon === undefined ? base.icon : icon,
        color: color === undefined ? base.color : color,
        updatedAt: now,
      };
    });
    this.model.refreshMachineView(ref);
    return this.model.annotationOf(ref);
  }

  /** Assigns, transfers or (with null) removes a machine's owner. For `all` only. */
  async assignOwner(
    caller: Caller,
    ref: MachineRef,
    ownerUserId: string | null,
  ): Promise<MachineAnnotation> {
    if (caller.scope !== 'all') {
      throw new ForbiddenException({
        code: 'scope_forbidden',
        message: 'Only administrators can assign an owner.',
      });
    }
    this.assertInLiveSnapshot(ref);
    const now = new Date();
    await this.store.update([ref], (current) => ({
      ...(current ?? newRecord(ref.hostId, ref.uuid, now)),
      ownerUserId,
      updatedAt: now,
    }));
    this.model.refreshMachineView(ref);
    return this.model.annotationOf(ref);
  }

  /** The layout of the machine's guest keyboard, `us` when none is set. */
  keyboardLayoutOf(ref: MachineRef): KeyboardLayoutId {
    return this.store.keyboardLayoutOf(ref);
  }

  /**
   * Sets the layout of a machine's guest keyboard. For its owner or `all`;
   * a 400 for a layout the tables do not have. The default layout is stored
   * as no value, so a machine set back to it keeps no row of its own.
   */
  async setKeyboardLayout(
    caller: Caller,
    ref: MachineRef,
    layout: unknown,
  ): Promise<KeyboardLayoutId> {
    const chosen = parseKeyboardLayout(layout);
    if (!this.model.isVisible(caller, ref)) {
      throw new LibvirtAdapterError('NotFound');
    }
    this.assertInLiveSnapshot(ref);
    const now = new Date();
    const keyboardLayout = storedKeyboardLayout(chosen);
    await this.store.update([ref], (current) => {
      if (!current && keyboardLayout === null) return undefined;
      return {
        ...(current ?? newRecord(ref.hostId, ref.uuid, now)),
        keyboardLayout,
        updatedAt: now,
      };
    });
    return this.store.keyboardLayoutOf(ref);
  }

  /** What is stored for Remote Desktop of the machine's guest. */
  rdpOf(ref: MachineRef): MachineRdpSettings {
    return this.store.rdpOf(ref);
  }

  /**
   * Sets where the machine's guest answers RDP; null uses what its host finds.
   * For `all` only, because the host connects there. The trusted certificate
   * stays: a different one at the new address needs a person's word.
   */
  async setRdpAddress(
    caller: Caller,
    ref: MachineRef,
    address: string | null,
  ): Promise<string | null> {
    if (caller.scope !== 'all') {
      throw new ForbiddenException({
        code: 'scope_forbidden',
        message: 'Only administrators can set the address of a machine.',
      });
    }
    const rdpAddress = parseRdpAddress(address);
    this.assertInLiveSnapshot(ref);
    const now = new Date();
    await this.store.update([ref], (current) => {
      if (!current && rdpAddress === null) return undefined;
      return {
        ...(current ?? newRecord(ref.hostId, ref.uuid, now)),
        rdpAddress,
        updatedAt: now,
      };
    });
    return this.store.rdpOf(ref).address;
  }

  /** Trusts this certificate instead of the one before. The caller made the scope check. */
  async trustRdpCertificate(
    ref: MachineRef,
    fingerprint: string,
  ): Promise<void> {
    const now = new Date();
    await this.store.update([ref], (current) => ({
      ...(current ?? newRecord(ref.hostId, ref.uuid, now)),
      rdpCertificate: fingerprint,
      updatedAt: now,
    }));
  }

  /**
   * Trusts the certificate if the machine has none yet. Returns whether it is
   * the trusted one now: another session may have been first.
   */
  async pinRdpCertificate(
    ref: MachineRef,
    fingerprint: string,
  ): Promise<boolean> {
    const now = new Date();
    await this.store.update([ref], (current) =>
      current?.rdpCertificate
        ? undefined
        : {
            ...(current ?? newRecord(ref.hostId, ref.uuid, now)),
            rdpCertificate: fingerprint,
            updatedAt: now,
          },
    );
    return this.store.rdpOf(ref).certificate === fingerprint;
  }

  // ---- linked remote desktops ----

  /** The remote desktops linked to the machine, oldest first. */
  connectionsOf(ref: MachineRef): readonly StoredConnection[] {
    return this.store.connectionsOf(ref);
  }

  /**
   * Replaces the linked remote desktops by what `change` makes of the stored
   * ones when the write's turn comes, so that no two writes undo each other.
   * What it throws ends the write. For the machine's owner or `all`.
   */
  async changeConnections(
    caller: Caller,
    ref: MachineRef,
    change: (connections: readonly StoredConnection[]) => StoredConnection[],
  ): Promise<void> {
    if (!this.model.isVisible(caller, ref)) {
      throw new LibvirtAdapterError('NotFound');
    }
    this.assertInLiveSnapshot(ref);
    const now = new Date();
    await this.store.update([ref], (current) => {
      const connections = change(current?.connections ?? []);
      return {
        ...(current ?? newRecord(ref.hostId, ref.uuid, now)),
        connections: connections.length > 0 ? connections : null,
        updatedAt: now,
      };
    });
  }

  /**
   * Trusts the certificate or host key if the connection has none yet. Returns
   * whether it is the trusted one now: false too when the connection leads
   * somewhere else by now, or is gone.
   */
  pinConnectionIdentity(
    ref: MachineRef,
    target: ConnectionTarget,
    fingerprint: string,
  ): Promise<boolean> {
    return this.setConnectionIdentity(
      ref,
      target,
      (identity) => identity ?? fingerprint,
      fingerprint,
    );
  }

  /** Trusts this one instead of the one before. False when the connection leads somewhere else by now, or is gone. */
  trustConnectionIdentity(
    ref: MachineRef,
    target: ConnectionTarget,
    fingerprint: string,
  ): Promise<boolean> {
    return this.setConnectionIdentity(
      ref,
      target,
      () => fingerprint,
      fingerprint,
    );
  }

  private async setConnectionIdentity(
    ref: MachineRef,
    target: ConnectionTarget,
    identityAfter: (identity: string | null) => string,
    fingerprint: string,
  ): Promise<boolean> {
    let isTrusted = false;
    await this.store.update([ref], (current) => {
      const connection = current?.connections?.find((each) =>
        isSameTarget(each, target),
      );
      if (!current?.connections || !connection) return undefined;
      const identity = identityAfter(connection.identity);
      isTrusted = identity === fingerprint;
      if (identity === connection.identity) return undefined;
      return {
        ...current,
        connections: current.connections.map((each) =>
          each === connection ? { ...each, identity } : each,
        ),
        updatedAt: new Date(),
      };
    });
    return isTrusted;
  }

  /** A user was deleted: their machines have no owner. Tags and notes stay. Returns how many machines changed. */
  async clearOwners(userIds: readonly string[]): Promise<number> {
    const owners = new Set(userIds);
    const now = new Date();
    const changed = await this.store.updateWhere(
      (record) => record.ownerUserId !== null && owners.has(record.ownerUserId),
      (record) => record && { ...record, ownerUserId: null, updatedAt: now },
    );
    for (const ref of changed) this.model.refreshMachineView(ref);
    return changed.length;
  }

  // ---- orphan cleanup ----

  /**
   * Counts every live host, then deletes the rows of machines that have been
   * missing from live snapshots for the grace period. Rows of hosts that exist
   * but are not live are left alone. Rows of hosts that no longer exist are
   * deleted once the grace period has passed since their last count: the clock
   * stops advancing when the host stops being live, so that is the time since
   * the removal. Returns the machines whose rows were deleted, and the ids of
   * the remote desktops that went with them.
   */
  async sweep(): Promise<{ deleted: MachineRef[]; connectionIds: string[] }> {
    const now = new Date();
    const grace = this.graceMs();
    const present = new Map<HostId, ReadonlySet<string>>();
    for (const hostId of this.model.liveHostIds()) {
      const snapshot = this.model.snapshotOf(hostId);
      if (!snapshot?.live) continue;
      present.set(hostId, snapshot.machineIds);
      const liveSince = this.liveSince.get(hostId) ?? now;
      this.liveSince.set(hostId, liveSince);
      await this.count(hostId, snapshot.machineIds, liveSince, now);
    }
    const existing = new Set(this.model.hostStatuses().map((h) => h.hostId));
    // A host removed while the orchestrator was down, or an event that was missed.
    await this.store.updateWhere(
      (record) => !existing.has(record.hostId) && record.hostRemovedAt === null,
      (record) => record && { ...record, hostRemovedAt: now },
    );
    const connectionIds: string[] = [];
    const deleted = await this.store.updateWhere(
      (record) =>
        (record.unseenMs >= grace &&
          present.get(record.hostId)?.has(record.uuid) === false) ||
        (!existing.has(record.hostId) &&
          now.getTime() - record.checkedAt.getTime() >= grace),
      (record) => {
        connectionIds.push(...(record?.connections ?? []).map(({ id }) => id));
        return null;
      },
    );
    return { deleted, connectionIds };
  }

  // ---- observing the read model ----

  private observe(event: InventoryReadEvent) {
    switch (event.kind) {
      case 'host-machines': {
        const now = new Date();
        const { hostId } = event.host;
        this.liveSince.set(hostId, now);
        this.run(
          this.count(
            hostId,
            new Set(event.machines.map((machine) => machine.uuid)),
            now,
            now,
          ),
        );
        return;
      }
      case 'host':
        if (!isLive(event.host)) this.endLive(event.host.hostId);
        if (this.isRemoved(event.host.hostId)) {
          this.run(this.suspendHost(event.host.hostId, new Date()));
        }
        return;
      case 'machine': {
        const ref = { hostId: event.machine.hostId, uuid: event.machine.uuid };
        const now = new Date();
        this.run(
          this.store.update([ref], (record) =>
            record && record.unseenMs > 0 ? seen(record, now) : undefined,
          ),
        );
        return;
      }
      case 'machine-removed': {
        // A dropped host's machines are not gone: the clock stays as it is.
        if (event.hostDropped) return;
        const ref = { hostId: event.hostId, uuid: event.uuid };
        const now = new Date();
        // The machine was there until now, so now is the last sighting.
        this.run(
          this.store.update([ref], (record) =>
            record ? seen(record, now) : undefined,
          ),
        );
      }
    }
  }

  /** The host's snapshot stopped following the host: count up to now, then stop counting. */
  private endLive(hostId: HostId) {
    const liveSince = this.liveSince.get(hostId);
    if (!liveSince) return;
    this.liveSince.delete(hostId);
    const snapshot = this.model.snapshotOf(hostId);
    if (!snapshot) return;
    this.run(this.count(hostId, snapshot.machineIds, liveSince, new Date()));
  }

  /** Machines in `present` were seen now; the other rows of the host were not. */
  private count(
    hostId: HostId,
    present: ReadonlySet<string>,
    liveSince: Date,
    now: Date,
  ) {
    return this.store.updateWhere(
      (record) => record.hostId === hostId,
      (record) => {
        if (!record) return undefined;
        if (present.has(record.uuid)) return seen(record, now);
        const counted = unseen(record, liveSince, now);
        // The host is back: its machines are the owners' again, seen or not.
        return counted.hostRemovedAt
          ? { ...counted, hostRemovedAt: null }
          : counted;
      },
    );
  }

  private isRemoved(hostId: HostId): boolean {
    return !this.model.hostStatuses().some((host) => host.hostId === hostId);
  }

  /**
   * The host was removed: its machines are for administrators only. The rows
   * stay for the grace period.
   */
  private suspendHost(hostId: HostId, now: Date) {
    return this.store.updateWhere(
      (record) => record.hostId === hostId && record.hostRemovedAt === null,
      (record) => record && { ...record, hostRemovedAt: now },
    );
  }

  private run(work: Promise<unknown>) {
    work.catch((error: unknown) =>
      this.logger.warn(
        `Updating the virtual machine metadata clock failed: ${String(error)}`,
      ),
    );
  }

  private assertInLiveSnapshot(ref: MachineRef) {
    const snapshot = this.model.snapshotOf(ref.hostId);
    if (!snapshot) throw new LibvirtAdapterError('NotFound');
    if (!snapshot.live) throw new LibvirtAdapterError('HostUnavailable');
    if (!snapshot.machineIds.has(ref.uuid)) {
      throw new LibvirtAdapterError('NotFound');
    }
  }
}
