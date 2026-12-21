import {
  Inject,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { errorBody } from '../../common/errors/error-body';
import { LibvirtAdapterError } from '../../libvirt/contracts/libvirt-error';
import type { MachineRef } from '../../libvirt/contracts/libvirt-host';
import {
  LIBVIRT_MACHINE_TUNING,
  MachineTuningInputError,
  type BlockIoTuneChange,
  type InterfaceBandwidthChange,
  type IothreadPin,
  type LibvirtMachineTuningPort,
  type LifecycleAction,
  type LifecycleEvent,
  type MachineTuning,
  type MemoryLimits,
  type NumaTuningChange,
  type SchedulerParameters,
  type TuningScope,
  type VcpuPin,
} from '../../libvirt/contracts/libvirt-machine-tuning';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import type { MachineActionContext } from '../lifecycle/machine-actions';
import { VirtualMachineLifecycleService } from '../lifecycle/virtual-machine-lifecycle.service';
import type { Caller } from '../scope/caller';

/**
 * A set of tuning changes applied together, in one scope. Every part is
 * optional; what is left out stays as it is.
 */
export interface MachineTuningChange {
  scope: TuningScope;
  vcpus?: number;
  vcpuPins?: VcpuPin[];
  emulatorPin?: number[];
  iothreadPins?: IothreadPin[];
  addIothreads?: number[];
  removeIothreads?: number[];
  memoryKib?: number;
  memoryStatsPeriod?: number;
  scheduler?: SchedulerParameters;
  memoryLimits?: MemoryLimits;
  numa?: NumaTuningChange;
  interfaces?: ({ mac: string } & InterfaceBandwidthChange)[];
  disks?: ({ target: string } & BlockIoTuneChange)[];
  lifecycle?: Partial<Record<LifecycleEvent, LifecycleAction>>;
}

type Step = { field: string; run: (signal?: AbortSignal) => Promise<void> };

const lifecycleEvents: readonly LifecycleEvent[] = [
  'poweroff',
  'reboot',
  'crash',
];

/**
 * The steps of a change in the order libvirt needs them: I/O threads are
 * removed and added before they are pinned, CPUs are enabled before they are
 * pinned. Each step names the input it comes from, so a refusal points at it.
 */
const stepsOf = (
  tuning: LibvirtMachineTuningPort,
  ref: MachineRef,
  change: MachineTuningChange,
): Step[] => {
  const { scope } = change;
  const steps: Step[] = [];
  const add = (field: string, run: Step['run']) => steps.push({ field, run });
  change.removeIothreads?.forEach((id, index) =>
    add(`removeIothreads.${index}`, (signal) =>
      tuning.removeIothread(ref, id, scope, signal),
    ),
  );
  change.addIothreads?.forEach((id, index) =>
    add(`addIothreads.${index}`, (signal) =>
      tuning.addIothread(ref, id, scope, signal),
    ),
  );
  if (change.vcpus !== undefined) {
    const count = change.vcpus;
    add('vcpus', (signal) => tuning.setVcpus(ref, count, scope, signal));
  }
  change.vcpuPins?.forEach((pin, index) =>
    add(`vcpuPins.${index}`, (signal) =>
      tuning.pinVcpu(ref, pin.vcpu, pin.cpus, scope, signal),
    ),
  );
  if (change.emulatorPin) {
    const cpus = change.emulatorPin;
    add('emulatorPin', (signal) =>
      tuning.pinEmulator(ref, cpus, scope, signal),
    );
  }
  change.iothreadPins?.forEach((pin, index) =>
    add(`iothreadPins.${index}`, (signal) =>
      tuning.pinIothread(ref, pin.id, pin.cpus, scope, signal),
    ),
  );
  if (change.memoryKib !== undefined) {
    const kib = change.memoryKib;
    add('memoryKib', (signal) => tuning.setMemory(ref, kib, scope, signal));
  }
  if (change.memoryStatsPeriod !== undefined) {
    const seconds = change.memoryStatsPeriod;
    add('memoryStatsPeriod', (signal) =>
      tuning.setMemoryStatsPeriod(ref, seconds, scope, signal),
    );
  }
  if (change.scheduler && Object.keys(change.scheduler).length > 0) {
    const parameters = change.scheduler;
    add('scheduler', (signal) =>
      tuning.setSchedulerParameters(ref, parameters, scope, signal),
    );
  }
  if (change.memoryLimits && Object.keys(change.memoryLimits).length > 0) {
    const limits = change.memoryLimits;
    add('memoryLimits', (signal) =>
      tuning.setMemoryLimits(ref, limits, scope, signal),
    );
  }
  if (change.numa) {
    const numa = change.numa;
    add('numa', (signal) => tuning.setNumaTuning(ref, numa, scope, signal));
  }
  change.interfaces?.forEach(({ mac, ...bandwidth }, index) =>
    add(`interfaces.${index}`, (signal) =>
      tuning.setInterfaceBandwidth(ref, mac, bandwidth, scope, signal),
    ),
  );
  change.disks?.forEach(({ target, ...ioTune }, index) =>
    add(`disks.${index}`, (signal) =>
      tuning.setBlockIoTune(ref, target, ioTune, scope, signal),
    ),
  );
  for (const event of lifecycleEvents) {
    const action = change.lifecycle?.[event];
    if (action) {
      add(`lifecycle.${event}`, (signal) =>
        tuning.setLifecycleAction(ref, event, action, scope, signal),
      );
    }
  }
  return steps;
};

/** The result of a change: the tuning read again, and how far the change got. */
export interface MachineTuningResult {
  tuning: MachineTuning;
  /** How many of the change's parts libvirt applied. */
  applied: number;
}

/**
 * A machine's live and stored tuning: CPU counts and pinning, I/O threads,
 * scheduler, memory and its limits, NUMA placement, interface shaping, disk
 * throttling and what happens on guest events. Administrators only, because
 * tuning reaches into the host's CPUs and memory.
 *
 * A change runs as one machine change (queued behind the machine's others,
 * recorded in the activity log as `tune`) but libvirt applies its parts one
 * call at a time: a refused part stops the rest, and what came before it
 * stays applied. The refusal says which part it was.
 */
@Injectable()
export class MachineTuningService {
  constructor(
    @Inject(LIBVIRT_MACHINE_TUNING)
    private readonly tuning: LibvirtMachineTuningPort,
    private readonly lifecycle: VirtualMachineLifecycleService,
    private readonly model: InventoryReadModel,
  ) {}

  async read(
    caller: Caller,
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachineTuning> {
    this.assertAdmin(caller, ref);
    return this.tuning.readTuning(lowerCased(ref), signal);
  }

  /** 422 `definition_invalid` names the refused part in `errors[0].field`; parts before it stay applied. */
  async update(
    context: MachineActionContext,
    ref: MachineRef,
    change: MachineTuningChange,
  ): Promise<MachineTuningResult> {
    this.assertAdmin(context.caller, ref);
    return this.lifecycle.runExclusive(
      context,
      ref,
      { action: 'tune' },
      async (machine, signal) => {
        const steps = stepsOf(this.tuning, machine, change);
        if (steps.length === 0) {
          throw new UnprocessableEntityException(
            errorBody(
              'definition_invalid',
              'The change has nothing to apply.',
              {
                errors: [{ field: 'change', code: 'empty_change' }],
              },
            ),
          );
        }
        let applied = 0;
        for (const step of steps) {
          try {
            await step.run(signal);
          } catch (error) {
            throw refusal(error, step.field, applied);
          }
          applied += 1;
        }
        return {
          tuning: await this.tuning.readTuning(machine, signal),
          applied,
        };
      },
    );
  }

  private assertAdmin(caller: Caller, ref: MachineRef) {
    if (
      caller.scope !== 'all' ||
      !this.model.isVisible(caller, lowerCased(ref))
    ) {
      throw new LibvirtAdapterError('NotFound');
    }
  }
}

const lowerCased = (ref: MachineRef): MachineRef => ({
  hostId: ref.hostId,
  uuid: ref.uuid.toLowerCase(),
});

/**
 * An input the adapter refused becomes a 422 naming the part of the change;
 * anything else (libvirt's own refusals) is left to the error interceptor.
 */
const refusal = (error: unknown, field: string, applied: number) => {
  if (!(error instanceof MachineTuningInputError)) return error;
  return new UnprocessableEntityException(
    errorBody('definition_invalid', error.message, {
      errors: [
        {
          field: `${field}${error.field ? `.${error.field}` : ''}`,
          code: error.code,
        },
      ],
      applied,
    }),
  );
};
