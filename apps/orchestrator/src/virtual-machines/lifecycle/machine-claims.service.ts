import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { getErrorMessage } from '../../common/error-message';
import { KeyedSerialQueue } from '../../common/keyed-serial-queue';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import type { MachineRef } from '../../libvirt/contracts/libvirt-host';
import {
  LIBVIRT_HOSTS,
  type LibvirtHostsPort,
} from '../../libvirt/contracts/libvirt-hosts.port';
import {
  LIBVIRT_INVENTORY_EVENTS,
  type LibvirtInventoryEventsPort,
} from '../../libvirt/contracts/libvirt-inventory-events.port';
import type { MachineSummary } from '../../libvirt/contracts/libvirt-machine';
import {
  OPEN_MACHINE_LEDGER,
  type OpenMachineLedgerPort,
  type OpenMachineQuotaError,
} from '../../open-machine-ledger/contracts/open-machine-ledger.port';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import type { InventoryReadEvent } from '../inventory/inventory-read-types';
import { MachineClaimRepository } from '../persistence/machine-claim.repository';
import { claimChanges, claimDecisionFor } from './machine-claims.rules';
import { VIRTUAL_MACHINES_FEATURE } from '../../feature-flags/feature-flag.registry';

/** The key of the VM counter in the open-machine ledger. */
const COUNTER_KEY = 'virtual-machines';

/** The conflict for a start or resume past the owner's open-machine limit. */
const openMachineQuotaError: OpenMachineQuotaError = (open, limit) =>
  new ConflictException({
    statusCode: 409,
    code: 'open_machine_quota_exceeded',
    message: `Open machine limit reached (${open}/${limit}). Stop a machine or device before starting another.`,
  });

const keyOf = (ref: MachineRef) => `${ref.hostId}/${ref.uuid}`;

/**
 * The open-machine claims of virtual machines. A claim is a row for a machine
 * that is open (anything but shut off); the owner's count is their machines'
 * claims, registered with the ledger so VMs and devices share one limit.
 *
 * Rebroid starts take a claim in a ledger transaction and are refused over
 * the limit. Everything else only observes: a machine seen running (a build
 * after `resynced`, an event) is claimed even when that puts its owner over the
 * limit, and one seen shut off or gone is released. Machines nobody owns are
 * claimed too but never counted.
 */
@Injectable()
export class MachineClaims implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MachineClaims.name);
  /** All writes go one at a time: claims are tiny and ordering matters more than speed. */
  private readonly queue = new KeyedSerialQueue<'claims'>();
  /** Machines with a Rebroid start in flight: an old "shut off" observation must not drop their claim. */
  private readonly held = new Map<string, number>();
  private stops: (() => void)[] = [];

  constructor(
    private readonly repository: MachineClaimRepository,
    @Inject(OPEN_MACHINE_LEDGER) private readonly ledger: OpenMachineLedgerPort,
    private readonly features: FeatureFlagsService,
    private readonly model: InventoryReadModel,
    @Inject(LIBVIRT_HOSTS)
    private readonly hosts: Pick<LibvirtHostsPort, 'list'>,
    @Inject(LIBVIRT_INVENTORY_EVENTS)
    private readonly events: LibvirtInventoryEventsPort,
  ) {}

  onModuleInit() {
    // While the feature is off Rebroid observes nothing, so stale claims must not hold back devices.
    this.ledger.register(COUNTER_KEY, (manager, ownerUserId) =>
      ownerUserId === null || !this.features.isEnabled(VIRTUAL_MACHINES_FEATURE)
        ? Promise.resolve(0)
        : this.repository.countOwnedIn(manager, ownerUserId),
    );
    this.stops.push(
      this.model.subscribe((event) => this.onReadEvent(event)),
      this.events.subscribe((change) => {
        if (change.kind === 'disconnected') this.dropRemovedHost(change.hostId);
      }),
    );
    for (const host of this.model.hostStatuses()) {
      if (host.available && !host.stale) void this.reconcileHost(host.hostId);
    }
  }

  onModuleDestroy() {
    for (const stop of this.stops) stop();
    this.stops = [];
  }

  /**
   * Takes the machine's claim for a Rebroid start. For an owner it first asks
   * the ledger for a free slot against `limit` (the machine's own claim, if it
   * has one, does not count against it); without an owner nothing is counted.
   * Returns whether the machine was already claimed.
   */
  async take(
    ref: MachineRef,
    ownerUserId: string | null,
    limit: number | undefined,
  ): Promise<{ alreadyClaimed: boolean }> {
    return this.queue.run('claims', () =>
      this.repository.transaction(async (manager) => {
        const alreadyClaimed = await this.repository.deleteIn(manager, ref);
        if (ownerUserId !== null) {
          await this.ledger.assertOpenMachineSlot(
            manager,
            ownerUserId,
            limit,
            openMachineQuotaError,
          );
        }
        await this.repository.insertIn(manager, ref, 'rebroid');
        return { alreadyClaimed };
      }),
    );
  }

  /** Keeps observations from releasing the machine's claim until the returned function is called. */
  hold(ref: MachineRef): () => void {
    const key = keyOf(ref);
    this.held.set(key, (this.held.get(key) ?? 0) + 1);
    return () => {
      const left = (this.held.get(key) ?? 1) - 1;
      if (left <= 0) this.held.delete(key);
      else this.held.set(key, left);
    };
  }

  /** Removes the machine's claim. */
  async release(ref: MachineRef): Promise<void> {
    await this.queue.run('claims', async () => {
      if (this.held.has(keyOf(ref))) return;
      await this.repository.transaction((manager) =>
        this.repository.deleteIn(manager, ref),
      );
    });
  }

  /** Claims or releases a machine for the state it was seen in. */
  async observe(machine: MachineSummary): Promise<void> {
    const decision = claimDecisionFor(machine.state);
    if (decision === 'keep') return;
    const ref = { hostId: machine.hostId, uuid: machine.uuid };
    if (decision === 'release') return this.release(ref);
    await this.queue.run('claims', () =>
      this.repository.transaction((manager) =>
        this.repository.insertIn(manager, ref, 'observed'),
      ),
    );
  }

  /** Makes a host's claims match its snapshot: running machines claimed, the others and the gone released. */
  async reconcileHost(hostId: string): Promise<void> {
    const machines = this.model
      .snapshotAll()
      .machines.filter((machine) => machine.hostId === hostId);
    await this.reconcile(hostId, machines);
  }

  private async reconcile(hostId: string, machines: readonly MachineSummary[]) {
    await this.queue.run('claims', async () => {
      const claimed = new Set(
        (await this.repository.listHost(hostId)).map(({ uuid }) => uuid),
      );
      const held = new Set(
        [...this.held.keys()]
          .filter((key) => key.startsWith(`${hostId}/`))
          .map((key) => key.slice(hostId.length + 1)),
      );
      const { add, remove } = claimChanges(claimed, machines, held);
      await this.repository.apply(
        add.map((uuid) => ({ hostId, uuid })),
        remove.map((uuid) => ({ hostId, uuid })),
      );
      await this.purgeRemovedHosts();
    });
  }

  private onReadEvent(event: InventoryReadEvent) {
    let work: Promise<void> | undefined;
    if (event.kind === 'host-machines') {
      work = this.reconcile(event.host.hostId, event.machines);
    } else if (event.kind === 'machine') {
      work = this.observe(event.machine);
    } else if (event.kind === 'machine-removed' && !event.hostDropped) {
      work = this.release({ hostId: event.hostId, uuid: event.uuid });
    }
    work?.catch((error: unknown) =>
      this.logger.warn(
        `Updating the machine claims failed: ${getErrorMessage(error)}`,
      ),
    );
  }

  private dropRemovedHost(hostId: string) {
    if (this.hosts.list().some((host) => host.id === hostId)) return;
    void this.queue
      .run('claims', () => this.repository.deleteHost(hostId))
      .catch((error: unknown) =>
        this.logger.warn(
          `Dropping the claims of a removed host failed: ${getErrorMessage(error)}`,
        ),
      );
  }

  /** A removed host's machines cannot be observed, so their claims would count for ever. */
  private async purgeRemovedHosts() {
    const known = new Set(this.hosts.list().map((host) => host.id));
    for (const hostId of await this.repository.hostIds()) {
      if (!known.has(hostId)) await this.repository.deleteHost(hostId);
    }
  }
}
