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
  type DefinitionAppliesAt,
  type DefinitionError,
  type LibvirtMachineDefinitionPort,
  type MachineDefinition,
  type MachineDefinitionChange,
} from '../../libvirt/contracts/libvirt-machine-definition';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import type { MachineActionContext } from '../lifecycle/machine-actions';
import { VirtualMachineLifecycleService } from '../lifecycle/virtual-machine-lifecycle.service';
import type { Caller } from '../scope/caller';

/** What an applied change returns: the definition read again, and when it takes effect. */
export interface MachineDefinitionUpdate {
  definition: MachineDefinition;
  appliesAt: DefinitionAppliesAt;
}

/**
 * What a machine's owner may not change: where a device connects to. A file
 * path, a pool volume, a network or bridge and a listen address can point at
 * another machine's disk or at the host, so only administrators set them, and
 * raw XML (which can name anything) is theirs too.
 */
const ownerRefusedFields: Readonly<Record<string, readonly string[]>> = {
  disk: ['sourceType', 'file', 'pool', 'volume'],
  interface: ['sourceType', 'network', 'bridge'],
  graphics: ['listen', 'address', 'port'],
};

/** The parts of a change that an owner-scoped caller may not make. */
const refusedForOwner = (
  change: MachineDefinitionChange,
  kindOf: (id: string) => string | undefined,
): DefinitionError[] => {
  const errors: DefinitionError[] = [];
  for (const operation of change.devices) {
    if (operation.op === 'remove') continue;
    const deviceId =
      operation.op === 'add' ? (operation.clientId ?? null) : operation.id;
    if (operation.xml !== undefined) {
      errors.push({ deviceId, field: null, code: 'rejected' });
    }
    const kind = operation.op === 'add' ? operation.kind : kindOf(operation.id);
    for (const field of ownerRefusedFields[kind ?? ''] ?? []) {
      if (operation.fields && field in operation.fields) {
        errors.push({ deviceId, field, code: 'rejected' });
      }
    }
  }
  return errors;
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
  ) {}

  /** `NotFound` when the machine is outside the caller's scope, as when it does not exist. */
  async read(
    caller: Caller,
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachineDefinition> {
    if (!this.model.isVisible(caller, ref)) {
      throw new LibvirtAdapterError('NotFound');
    }
    return this.definitions.read(ref, signal);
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
          definition: outcome.definition,
          appliesAt: outcome.appliesAt,
        };
      },
      ({ appliesAt }) => ({ appliesAt }),
    );
  }
}
