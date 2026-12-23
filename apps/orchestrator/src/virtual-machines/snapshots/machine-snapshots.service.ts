import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { errorBody } from '../../common/errors/error-body';
import {
  LibvirtAdapterError,
  type MachineRef,
  LIBVIRT_MACHINE_SNAPSHOTS,
  type LibvirtMachineSnapshotsPort,
  type MachineSnapshot,
  type SnapshotRequest,
} from '@rebroid/libvirt-adapter/contracts';
import { ownerMayRestore } from '../definition/owner-hardware-policy';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import type {
  MachineActionContext,
  MachineActionResult,
} from '../lifecycle/machine-actions';
import { MachineClaims } from '../lifecycle/machine-claims.service';
import { VirtualMachineLifecycleService } from '../lifecycle/virtual-machine-lifecycle.service';
import type { Caller } from '../scope/caller';

const offStates = new Set(['shutoff', 'crashed']);

/**
 * A machine's snapshots. Anyone who sees the machine may list, take, revert
 * and delete them; the web app grants owners this with its own permission,
 * because a snapshot holds the guest's disks and memory and reverting
 * discards what happened since.
 *
 * Each change is a machine change: admitted as `vm_change` (refused during a
 * restore), queued behind the machine's other changes and recorded in the
 * activity log. A revert can start or stop the machine: one that opens a
 * stopped machine is claimed against the owner's open-machine limit like a
 * start, and the claim follows the state the machine is read in afterwards.
 */
@Injectable()
export class MachineSnapshotsService {
  constructor(
    @Inject(LIBVIRT_MACHINE_SNAPSHOTS)
    private readonly snapshots: LibvirtMachineSnapshotsPort,
    private readonly lifecycle: VirtualMachineLifecycleService,
    private readonly model: InventoryReadModel,
    private readonly claims: MachineClaims,
  ) {}

  /** Rejects as `NotFound` when the machine is outside the caller's scope, as when it does not exist. */
  async list(
    caller: Caller,
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachineSnapshot[]> {
    this.assertVisible(caller, ref);
    return this.snapshots.list(ref, signal);
  }

  /** 409 `snapshot_exists` when the machine has a snapshot of that name. */
  async create(
    context: MachineActionContext,
    ref: MachineRef,
    request: SnapshotRequest,
  ): Promise<MachineSnapshot> {
    this.assertVisible(context.caller, ref);
    return this.lifecycle.runExclusive(
      context,
      ref,
      { action: 'snapshot-create' },
      async (machine, signal) => {
        const existing = await this.snapshots.list(machine, signal);
        if (existing.some((snapshot) => snapshot.name === request.name)) {
          throw new ConflictException(
            errorBody(
              'snapshot_exists',
              'The machine already has a snapshot with this name.',
            ),
          );
        }
        context.beforeSnapshotChange?.();
        return this.snapshots.create(machine, request, signal);
      },
    );
  }

  /**
   * Returns the machine as it is after the revert. A snapshot brings back the
   * machine's definition too, so for an owner it is refused with 403
   * `snapshot_reserved_hardware` when that changes what only administrators set.
   * Fails with a `MachineUnreadError` when only the read after it failed.
   */
  async revert(
    context: MachineActionContext,
    ref: MachineRef,
    name: string,
  ): Promise<MachineActionResult> {
    this.assertVisible(context.caller, ref);
    return this.lifecycle.runExclusive(
      context,
      ref,
      { action: 'snapshot-revert' },
      async (machine, signal) => {
        const target = (await this.snapshots.list(machine, signal)).find(
          (snapshot) => snapshot.name === name,
        );
        if (!target) throw new LibvirtAdapterError('NotFound');
        if (context.caller.scope !== 'all') {
          await this.assertOwnerMayRevert(machine, name, signal);
        }
        const revert = async () => {
          context.beforeSnapshotChange?.();
          await this.snapshots.revert(machine, name, signal);
        };
        const { machine: before } = await this.model.readFresh(machine, signal);
        // A snapshot with memory brings the machine back running, so reverting a stopped one opens it.
        if (target.memory !== 'none' && offStates.has(before.state)) {
          await this.lifecycle.openingMachine(context, machine, revert);
        } else {
          await revert();
        }
        const result = await this.lifecycle.readAfterChange(machine, signal);
        await this.claims.observe(result.machine);
        return result;
      },
    );
  }

  async delete(
    context: MachineActionContext,
    ref: MachineRef,
    name: string,
  ): Promise<void> {
    this.assertVisible(context.caller, ref);
    return this.lifecycle.runExclusive(
      context,
      ref,
      { action: 'snapshot-delete' },
      (machine, signal) => this.snapshots.delete(machine, name, signal),
    );
  }

  private async assertOwnerMayRevert(
    machine: MachineRef,
    name: string,
    signal?: AbortSignal,
  ) {
    const changes = await this.snapshots.definitionChanges(
      machine,
      name,
      signal,
    );
    if (ownerMayRestore(changes)) return;
    throw new ForbiddenException(
      errorBody(
        'snapshot_reserved_hardware',
        'The snapshot has other hardware settings than the machine, and only an administrator can change those.',
      ),
    );
  }

  private assertVisible(caller: Caller, ref: MachineRef) {
    if (!this.model.isVisible(caller, ref)) {
      throw new LibvirtAdapterError('NotFound');
    }
  }
}
