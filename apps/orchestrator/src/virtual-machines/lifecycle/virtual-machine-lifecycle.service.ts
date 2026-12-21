import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { KeyedSerialQueue } from '../../common/keyed-serial-queue';
import {
  INSTANCE_ADMISSION,
  type InstanceAdmissionPort,
} from '../../instance-admission/contracts/instance-admission.port';
import { LibvirtAdapterError } from '../../libvirt/contracts/libvirt-error';
import type { MachineRef } from '../../libvirt/contracts/libvirt-host';
import {
  LIBVIRT_MACHINE_LIFECYCLE,
  type LibvirtMachineLifecyclePort,
} from '../../libvirt/contracts/libvirt-machine-lifecycle.port';
import type { ConsoleSetupAppliesAt } from '../../libvirt/contracts/libvirt-console.port';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import {
  MACHINE_ACTION_JOURNAL,
  type MachineActionContext,
  type MachineActionJournal,
  type MachineActionRecord,
  type MachineActionResult,
  type MachinePowerAction,
} from './machine-actions';
import { MachineClaims } from './machine-claims.service';

const lowerCased = (ref: MachineRef): MachineRef => ({
  hostId: ref.hostId,
  uuid: ref.uuid.toLowerCase(),
});

/** The call to libvirt that each power action makes. */
const powerCalls: Readonly<
  Record<
    MachinePowerAction,
    (
      port: LibvirtMachineLifecyclePort,
      ref: MachineRef,
      signal?: AbortSignal,
    ) => Promise<void>
  >
> = {
  start: (port, ref, signal) => port.start(ref, signal),
  shutdown: (port, ref, signal) => port.shutdown(ref, signal),
  'force-off': (port, ref, signal) => port.forceOff(ref, signal),
  reboot: (port, ref, signal) => port.reboot(ref, signal),
  reset: (port, ref, signal) => port.reset(ref, signal),
  pause: (port, ref, signal) => port.pause(ref, signal),
  resume: (port, ref, signal) => port.resume(ref, signal),
};

/** Errors after which the machine may or may not have changed: the claim is left for the next observation to settle. */
const isUncertain = (error: unknown) =>
  error instanceof LibvirtAdapterError &&
  (error.kind === 'Timeout' || error.kind === 'ConnectionLost');

/** How long after an uncertain start the machine is read again, one entry per try. */
const uncertainStartRereadDelaysMs: readonly number[] = [3_000, 10_000];

/**
 * The domain's way of changing a machine's power state. Both the action
 * routes and (later) scheduled tasks call it.
 *
 * Every action is admitted work of kind `vm_change`, so a restore refuses new
 * ones and waits for those running. Actions on one machine run one at a time
 * in the order they arrive; machines and hosts do not wait for each other.
 * Libvirt decides whether an action fits the machine's state (`InvalidState`).
 *
 * A start, or a resume from shut off, first claims an open-machine slot for
 * the machine's owner inside a ledger transaction, using the limit in the
 * context. When libvirt then refuses or fails, the machine is read again and
 * its claim follows what was seen. After the libvirt call the machine is read
 * again; the result is that fresh summary (and the read model's snapshot is
 * updated with it). A shutdown returns once libvirt accepted the request, so
 * the summary usually still says running.
 *
 * Every action is reported to the `MachineActionJournal` with its actor.
 */
@Injectable()
export class VirtualMachineLifecycleService implements OnModuleDestroy {
  private readonly queue = new KeyedSerialQueue<string>();
  private readonly rereads = new Set<NodeJS.Timeout>();

  constructor(
    @Inject(INSTANCE_ADMISSION)
    private readonly admission: InstanceAdmissionPort,
    @Inject(LIBVIRT_MACHINE_LIFECYCLE)
    private readonly lifecycle: LibvirtMachineLifecyclePort,
    private readonly model: InventoryReadModel,
    private readonly claims: MachineClaims,
    @Inject(MACHINE_ACTION_JOURNAL)
    private readonly journal: MachineActionJournal,
  ) {}

  onModuleDestroy() {
    for (const timer of this.rereads) clearTimeout(timer);
    this.rereads.clear();
  }

  /** `NotFound` when the machine is outside the caller's scope, as when it does not exist. */
  perform(
    context: MachineActionContext,
    ref: MachineRef,
    action: MachinePowerAction,
  ): Promise<MachineActionResult> {
    return this.run(context, ref, { action }, (machine, signal) =>
      this.powerAction(context, machine, action, signal),
    );
  }

  /** Turns the machine's autostart on or off. */
  setAutostart(
    context: MachineActionContext,
    ref: MachineRef,
    enabled: boolean,
  ): Promise<MachineActionResult> {
    return this.run(
      context,
      ref,
      { action: 'autostart', enabled },
      async (machine, signal) => {
        await this.lifecycle.setAutostart(machine, enabled, signal);
      },
    );
  }

  private run(
    context: MachineActionContext,
    ref: MachineRef,
    what: Pick<MachineActionRecord, 'action' | 'enabled'>,
    work: (ref: MachineRef, signal?: AbortSignal) => Promise<void>,
  ): Promise<MachineActionResult> {
    return this.runExclusive(context, ref, what, async (machine, signal) => {
      await work(machine, signal);
      const result = await this.model.readFresh(machine, signal);
      await this.claims.observe(result.machine);
      return result;
    });
  }

  /**
   * Runs a change of one machine: refused as `NotFound` outside the caller's
   * scope, admitted as `vm_change` (a restore refuses it), queued behind the
   * machine's other changes and reported to the journal with the context's
   * actor. `work` gets the machine's reference in canonical form. `outcomeOf`
   * adds details to the journal's entry for a success.
   */
  async runExclusive<T>(
    context: MachineActionContext,
    given: MachineRef,
    what: Pick<MachineActionRecord, 'action' | 'enabled'>,
    work: (ref: MachineRef, signal?: AbortSignal) => Promise<T>,
    outcomeOf?: (value: T) => { appliesAt?: ConsoleSetupAppliesAt },
  ): Promise<T> {
    const ref = lowerCased(given);
    if (!this.model.isVisible(context.caller, ref)) {
      throw new LibvirtAdapterError('NotFound');
    }
    return this.admission.admit('vm_change', () =>
      this.queue.run(`${ref.hostId}/${ref.uuid}`, async () => {
        const handle = this.journal.begin({
          ref,
          actor: context.actor,
          ...what,
        });
        try {
          context.signal?.throwIfAborted();
          const value = await work(ref, context.signal);
          handle.finish({ ok: true, ...outcomeOf?.(value) });
          return value;
        } catch (error) {
          handle.finish({ ok: false, error });
          throw error;
        }
      }),
    );
  }

  private async powerAction(
    context: MachineActionContext,
    ref: MachineRef,
    action: MachinePowerAction,
    signal?: AbortSignal,
  ): Promise<void> {
    const call = () => powerCalls[action](this.lifecycle, ref, signal);
    if (!(await this.opensMachine(ref, action, signal))) return call();
    return this.openingMachine(context, ref, call);
  }

  /**
   * Runs `call`, which opens a machine that is shut off, under an open-machine
   * claim taken against the owner's limit. A call that fails settles the claim
   * by the state the machine is seen in. Run it inside `runExclusive`.
   */
  async openingMachine(
    context: MachineActionContext,
    ref: MachineRef,
    call: () => Promise<void>,
  ): Promise<void> {
    const stopHolding = this.claims.hold(ref);
    let alreadyClaimed: boolean;
    try {
      ({ alreadyClaimed } = await this.claims.take(
        ref,
        this.model.ownerOf(ref),
        context.maxOpenMachines,
      ));
    } catch (error) {
      stopHolding();
      throw error;
    }
    try {
      await call();
    } catch (error) {
      stopHolding();
      await this.settleClaim(ref, alreadyClaimed, error);
      throw error;
    }
    stopHolding();
  }

  /** Whether the action would open a machine that is shut off: a start, or a resume of a machine found shut off. */
  private async opensMachine(
    ref: MachineRef,
    action: MachinePowerAction,
    signal?: AbortSignal,
  ): Promise<boolean> {
    if (action === 'start') return true;
    if (action !== 'resume') return false;
    const { machine } = await this.model.readFresh(ref, signal);
    return machine.state === 'shutoff';
  }

  /** The start did not go through: the claim follows the state the machine is seen in. */
  private async settleClaim(
    ref: MachineRef,
    alreadyClaimed: boolean,
    error: unknown,
  ): Promise<void> {
    if (isUncertain(error)) {
      this.scheduleReread(ref, 0);
      return;
    }
    try {
      const { machine } = await this.model.readFresh(ref);
      await this.claims.observe(machine);
    } catch {
      if (!alreadyClaimed) await this.claims.release(ref);
    }
  }

  /**
   * After a timeout or a lost connection the start may have gone through, so
   * the machine is read again a few seconds later (up to a couple of tries,
   * later ones further apart) and its claim follows what is seen. It stops
   * once the host is not connected: the host's next resync settles the claim.
   */
  private scheduleReread(ref: MachineRef, attempt: number) {
    const delay = uncertainStartRereadDelaysMs[attempt];
    if (delay === undefined) return;
    const timer = setTimeout(() => {
      this.rereads.delete(timer);
      void this.reread(ref, attempt);
    }, delay);
    timer.unref();
    this.rereads.add(timer);
  }

  private async reread(ref: MachineRef, attempt: number) {
    try {
      const { machine } = await this.model.readFresh(ref);
      await this.claims.observe(machine);
    } catch (error) {
      const gone =
        error instanceof LibvirtAdapterError &&
        (error.kind === 'HostUnavailable' || error.kind === 'NotFound');
      if (!gone) this.scheduleReread(ref, attempt + 1);
    }
  }
}
