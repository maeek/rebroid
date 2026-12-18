import {
  ConflictException,
  ForbiddenException,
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
      throw new ForbiddenException(
        errorBody(
          'scope_forbidden',
          'Only administrators can edit a machine’s hardware.',
        ),
      );
    }
    return this.lifecycle.runExclusive(
      context,
      ref,
      { action: 'edit-definition' },
      async (machine, signal) => {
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
