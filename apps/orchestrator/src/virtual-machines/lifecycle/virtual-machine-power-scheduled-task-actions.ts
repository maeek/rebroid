import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import {
  OWNER_OPEN_DEVICE_LIMIT,
  type OwnerOpenDeviceLimitPort,
} from '../../open-machine-ledger/contracts/owner-open-device-limit.port';
import { LibvirtAdapterError } from '../../libvirt/contracts/libvirt-error';
import {
  isHostId,
  isMachineUuid,
  type MachineRef,
} from '../../libvirt/contracts/libvirt-host';
import {
  SCHEDULED_TASK_ACTIONS,
  type ScheduledTaskActionRegistryPort,
} from '../../scheduled-tasks/contracts/scheduled-task-actions.port';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import type { Caller } from '../scope/caller';
import type {
  MachineActionContext,
  MachinePowerAction,
} from './machine-actions';
import { VirtualMachineLifecycleService } from './virtual-machine-lifecycle.service';
import { VIRTUAL_MACHINES_FEATURE } from '../../feature-flags/feature-flag.registry';

export const startVirtualMachineAction = 'start_virtual_machine';
export const shutDownVirtualMachineAction = 'shut_down_virtual_machine';

/** A scheduled task acts for no user, on every machine. */
const schedulerCaller: Caller = { userId: 'scheduled-task', scope: 'all' };

const invalid = (message: string) => new BadRequestException(message);

/** The machine ref of a payload, by format only. The uuid is lower-cased. */
const parseMachineRef = (
  payload: Record<string, unknown> | null | undefined,
): MachineRef => {
  const { hostId, uuid } = payload ?? {};
  if (!isHostId(hostId))
    throw invalid('The payload needs the id of the host of the machine.');
  if (!isMachineUuid(uuid))
    throw invalid('The payload needs the UUID of the machine.');
  return { hostId, uuid: uuid.toLowerCase() };
};

/** What the run says when libvirt's answer is the reason: the adapter's message is already safe. */
const failure = (verb: string, error: unknown): unknown => {
  if (!(error instanceof LibvirtAdapterError)) return error;
  if (error.kind === 'NotFound')
    return new Error(`${verb} failed: the virtual machine was not found.`);
  return new Error(`${verb} failed: ${error.message}`);
};

interface PowerTask {
  type: string;
  action: Extract<MachinePowerAction, 'start' | 'shutdown'>;
  verb: string;
  label: string;
  description: string;
}

const powerTasks: readonly PowerTask[] = [
  {
    type: startVirtualMachineAction,
    action: 'start',
    verb: 'Start',
    label: 'Start virtual machine',
    description:
      'Start a chosen virtual machine. The run fails when the machine is missing, its host is not connected or the owner has reached the open-machine limit.',
  },
  {
    type: shutDownVirtualMachineAction,
    action: 'shutdown',
    verb: 'Shut down',
    label: 'Shut down virtual machine',
    description:
      'Ask a chosen virtual machine to shut down. The run fails when the machine is missing or its host is not connected.',
  },
];

/**
 * Registers the scheduled "start" and "shut down" of one virtual machine. Runs
 * go through the lifecycle service with scope `all` and the task as actor, so
 * they share ordering, the restore guard, claims and activity with the routes.
 */
@Injectable()
export class VirtualMachinePowerScheduledTaskActions {
  constructor(
    @Inject(SCHEDULED_TASK_ACTIONS)
    registry: ScheduledTaskActionRegistryPort,
    private readonly lifecycle: VirtualMachineLifecycleService,
    private readonly model: InventoryReadModel,
    @Inject(OWNER_OPEN_DEVICE_LIMIT)
    private readonly limits: OwnerOpenDeviceLimitPort,
    private readonly features: FeatureFlagsService,
  ) {
    for (const task of powerTasks) {
      registry.register({
        type: task.type,
        label: task.label,
        description: task.description,
        featureFlag: VIRTUAL_MACHINES_FEATURE,
        normalizePayload: (payload) => this.normalize(payload),
        run: (payload, { taskName }) => this.perform(task, payload, taskName),
      });
    }
  }

  /** By format, and against the host's snapshot while the host is connected. */
  private normalize(payload: Record<string, unknown> | null | undefined) {
    const ref = parseMachineRef(payload);
    const snapshot = this.model.snapshotOf(ref.hostId);
    if (snapshot?.live && !snapshot.machineIds.has(ref.uuid))
      throw invalid('The virtual machine was not found on its host.');
    return { hostId: ref.hostId, uuid: ref.uuid };
  }

  private async perform(
    task: PowerTask,
    payload: Record<string, unknown> | null,
    taskName: string,
  ) {
    const ref = parseMachineRef(payload);
    const context: MachineActionContext = {
      caller: schedulerCaller,
      actor: { kind: 'scheduled-task', taskName },
      maxOpenMachines:
        task.action === 'start' ? await this.limitOf(ref) : undefined,
    };
    try {
      await this.lifecycle.perform(context, ref, task.action);
    } catch (error) {
      throw failure(task.verb, error);
    }
  }

  /**
   * The limit of the machine's owner. An unowned machine does not count, and
   * with `feature.resource-quota` off the ledger counts nothing, so the web
   * app is not asked.
   */
  private async limitOf(ref: MachineRef): Promise<number | undefined> {
    if (!this.features.isEnabled('feature.resource-quota')) return undefined;
    return this.limits.openDeviceLimit(this.model.ownerOf(ref));
  }
}
