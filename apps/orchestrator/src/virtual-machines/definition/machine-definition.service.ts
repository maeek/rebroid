import {
  ConflictException,
  Inject,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { errorBody } from '../../common/errors/error-body';
import { LibvirtAdapterError } from '../../libvirt/contracts/libvirt-error';
import type { MachineRef } from '../../libvirt/contracts/libvirt-host';
import {
  LIBVIRT_MACHINE_DEFINITION,
  diskLimitFields,
  supportsDeviceFields,
  type DefinitionDeviceKind,
  type DefinitionAppliesAt,
  type DefinitionError,
  type LibvirtMachineDefinitionPort,
  type MachineDefinition,
  type MachineDefinitionChange,
} from '../../libvirt/contracts/libvirt-machine-definition';
import {
  LIBVIRT_MACHINE_INSIGHTS,
  type LibvirtMachineInsightsPort,
} from '../../libvirt/contracts/libvirt-machine-insights';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import { ownerSeesAllPending } from '../insights/machine-insights.service';
import type { MachineActionContext } from '../lifecycle/machine-actions';
import { VirtualMachineLifecycleService } from '../lifecycle/virtual-machine-lifecycle.service';
import type { Caller } from '../scope/caller';

/** What an applied change returns: the definition read again, and when it takes effect. */
export interface MachineDefinitionUpdate {
  definition: MachineDefinition;
  appliesAt: DefinitionAppliesAt;
}

/**
 * What a machine's owner may not change: where a device connects to, and the
 * limits an administrator sets on it. A file path, a pool volume, a network or
 * bridge and a listen address can point at another machine's disk or at the
 * host, so only administrators set them, and raw XML (which can name anything)
 * is theirs too. Disk I/O limits protect the host's storage from one machine.
 */
const ownerRefusedFields: Readonly<Record<string, readonly string[]>> = {
  disk: ['sourceType', 'file', 'pool', 'volume', ...diskLimitFields],
  interface: ['sourceType', 'network', 'bridge'],
  graphics: ['listen', 'address', 'port'],
};

/** The parts of a change that an owner-scoped caller may not make. */
const refusedForOwner = (
  change: MachineDefinitionChange,
  kindOf: (id: string) => DefinitionDeviceKind | undefined,
): DefinitionError[] => {
  const errors: DefinitionError[] = [];
  if (change.tuning || change.domainXml !== undefined)
    errors.push({ deviceId: null, field: null, code: 'rejected' });
  for (const operation of change.devices) {
    const kind = operation.op === 'add' ? operation.kind : kindOf(operation.id);
    if (kind && !supportsDeviceFields(kind)) {
      errors.push({
        deviceId:
          operation.op === 'add' ? (operation.clientId ?? null) : operation.id,
        field: null,
        code: 'rejected',
      });
      continue;
    }
    if (operation.op === 'remove') continue;
    const deviceId =
      operation.op === 'add' ? (operation.clientId ?? null) : operation.id;
    if (operation.xml !== undefined) {
      errors.push({ deviceId, field: null, code: 'rejected' });
    }
    for (const field of ownerRefusedFields[kind ?? ''] ?? []) {
      if (operation.fields && field in operation.fields) {
        errors.push({ deviceId, field, code: 'rejected' });
      }
    }
  }
  return errors;
};

const visibleDefinition = (
  caller: Caller,
  definition: MachineDefinition,
): MachineDefinition =>
  caller.scope === 'all'
    ? definition
    : {
        ...definition,
        tuning: undefined,
        devices: definition.devices.filter((device) =>
          supportsDeviceFields(device.kind),
        ),
      };

/**
 * A machine's stored definition as the hardware editor sees it, and the one
 * way it is changed. An edit is a machine change: admitted as `vm_change`
 * (refused during a restore), queued behind the machine's other changes and
 * recorded in the activity log as "Edit definition". It never restarts a
 * running machine, which gets the change at its next start.
 */
@Injectable()
export class MachineDefinitionService {
  constructor(
    @Inject(LIBVIRT_MACHINE_DEFINITION)
    private readonly definitions: LibvirtMachineDefinitionPort,
    private readonly lifecycle: VirtualMachineLifecycleService,
    private readonly model: InventoryReadModel,
    @Inject(LIBVIRT_MACHINE_INSIGHTS)
    private readonly insights: LibvirtMachineInsightsPort,
  ) {}

  async hostDevices(caller: Caller, ref: MachineRef) {
    if (caller.scope !== 'all' || !this.model.isVisible(caller, ref))
      throw new LibvirtAdapterError('NotFound');
    return this.definitions.hostDevices(ref);
  }

  async preview(
    caller: Caller,
    ref: MachineRef,
    change: MachineDefinitionChange,
  ) {
    if (caller.scope !== 'all' || !this.model.isVisible(caller, ref))
      throw new LibvirtAdapterError('NotFound');
    const result = await this.definitions.preview(ref, change);
    if ('status' in result) {
      if (result.status === 'stale')
        throw new ConflictException(
          errorBody(
            'definition_conflict',
            'The machine’s definition changed since it was read.',
          ),
        );
      throw new UnprocessableEntityException(
        errorBody(
          'definition_invalid',
          'The XML or pending changes were refused.',
          { errors: result.errors },
        ),
      );
    }
    return result;
  }

  /** `NotFound` when the machine is outside the caller's scope, as when it does not exist. */
  async read(
    caller: Caller,
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachineDefinition> {
    if (!this.model.isVisible(caller, ref)) {
      throw new LibvirtAdapterError('NotFound');
    }
    return visibleDefinition(caller, await this.definitions.read(ref, signal));
  }

  /**
   * Applies the change as one redefinition, or changes nothing. 409
   * `definition_conflict` when the machine's definition is not the revision
   * the caller read; 422 `definition_invalid` with the refused parts. Only
   * for the `all` scope: a definition can name any file of the host.
   */
  async edit(
    context: MachineActionContext,
    ref: MachineRef,
    change: MachineDefinitionChange,
  ): Promise<MachineDefinitionUpdate> {
    if (!this.model.isVisible(context.caller, ref)) {
      throw new LibvirtAdapterError('NotFound');
    }
    if (context.caller.scope !== 'all') {
      const current = await this.definitions.read(ref);
      const kinds = new Map(current.devices.map((d) => [d.id, d.kind]));
      const errors = refusedForOwner(change, (id) => kinds.get(id));
      if (errors.length > 0) {
        throw new UnprocessableEntityException(
          errorBody(
            'definition_invalid',
            'The change was refused. See `errors` for the parts.',
            { errors },
          ),
        );
      }
    }
    return this.lifecycle.runExclusive(
      context,
      ref,
      { action: 'edit-definition' },
      async (machine, signal) => {
        // Ownership is checked again at apply time: it may have moved while queued.
        if (!this.model.isVisible(context.caller, machine)) {
          throw new LibvirtAdapterError('NotFound');
        }
        const outcome = await this.definitions.apply(machine, change, signal);
        if (outcome.status === 'stale') {
          throw new ConflictException(
            errorBody(
              'definition_conflict',
              'The machine’s definition changed since it was read.',
            ),
          );
        }
        if (outcome.status === 'invalid') {
          throw new UnprocessableEntityException(
            errorBody(
              'definition_invalid',
              'The change was refused. See `errors` for the parts.',
              { errors: outcome.errors },
            ),
          );
        }
        // The snapshot follows the change without waiting for libvirt's event.
        await this.model.readFresh(machine, signal).catch(() => undefined);
        return {
          definition: visibleDefinition(context.caller, outcome.definition),
          appliesAt: outcome.appliesAt,
        };
      },
      ({ appliesAt }) => ({ appliesAt }),
    );
  }

  /**
   * Drops the changes a running machine waits to get at its next start by
   * storing the configuration it runs with. Recorded as "Edit definition".
   * 409 `definition_conflict` when `expectedRevision` is stale; 422
   * `definition_invalid` when the host refuses the running configuration or
   * an owner would drop a change their editor does not show.
   */
  async discardPending(
    context: MachineActionContext,
    ref: MachineRef,
    expectedRevision: string,
  ): Promise<MachineDefinitionUpdate> {
    if (!this.model.isVisible(context.caller, ref)) {
      throw new LibvirtAdapterError('NotFound');
    }
    return this.lifecycle.runExclusive(
      context,
      ref,
      { action: 'edit-definition' },
      async (machine, signal) => {
        if (!this.model.isVisible(context.caller, machine)) {
          throw new LibvirtAdapterError('NotFound');
        }
        if (context.caller.scope !== 'all') {
          const { changes } = await this.insights.pendingChanges(
            machine,
            signal,
          );
          if (!ownerSeesAllPending(changes)) {
            throw new UnprocessableEntityException(
              errorBody(
                'definition_invalid',
                'Some waiting changes can only be dropped by an administrator.',
                {
                  errors: [{ deviceId: null, field: null, code: 'rejected' }],
                },
              ),
            );
          }
        }
        const outcome = await this.definitions.discardPending(
          machine,
          expectedRevision,
          signal,
        );
        if (outcome.status === 'stale') {
          throw new ConflictException(
            errorBody(
              'definition_conflict',
              'The machine’s definition changed since it was read.',
            ),
          );
        }
        if (outcome.status === 'invalid') {
          throw new UnprocessableEntityException(
            errorBody(
              'definition_invalid',
              'The host refused the running configuration.',
              { errors: outcome.errors },
            ),
          );
        }
        await this.model.readFresh(machine, signal).catch(() => undefined);
        return {
          definition: visibleDefinition(context.caller, outcome.definition),
          appliesAt: outcome.appliesAt,
        };
      },
      ({ appliesAt }) => ({ appliesAt }),
    );
  }
}
