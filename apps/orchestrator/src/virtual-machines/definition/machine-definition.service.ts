import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { errorBody } from '../../common/errors/error-body';
import {
  LibvirtAdapterError,
  type MachineRef,
  LIBVIRT_MACHINE_DEFINITION,
  supportsDeviceFields,
  type DefinitionAppliesAt,
  type DefinitionError,
  type LibvirtMachineDefinitionPort,
  type MachineDefinition,
  type MachineDefinitionChange,
  LIBVIRT_MACHINE_INSIGHTS,
  type LibvirtMachineInsightsPort,
} from '@rebroid/libvirt-adapter/contracts';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import { ownerSeesAllPending } from '../insights/machine-insights.service';
import type { MachineActionContext } from '../lifecycle/machine-actions';
import { VirtualMachineLifecycleService } from '../lifecycle/virtual-machine-lifecycle.service';
import type { Caller } from '../scope/caller';
import { ownerMayRestore, refusedForOwner } from './owner-hardware-policy';

/** What an applied change returns: the definition read again, and when it takes effect. */
export interface MachineDefinitionUpdate {
  definition: MachineDefinition;
  appliesAt: DefinitionAppliesAt;
}

const definitionConflict = () =>
  new ConflictException(
    errorBody(
      'definition_conflict',
      'The machine’s definition changed since it was read.',
    ),
  );

const refusedChange = (errors: readonly DefinitionError[]) =>
  new UnprocessableEntityException(
    errorBody(
      'definition_invalid',
      'The change was refused. See `errors` for the parts.',
      { errors },
    ),
  );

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
      if (result.status === 'stale') throw definitionConflict();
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
   * the caller read; 422 `definition_invalid` with the refused parts. An
   * owner may change only what `owner-hardware-policy.ts` allows.
   */
  async edit(
    context: MachineActionContext,
    ref: MachineRef,
    change: MachineDefinitionChange,
  ): Promise<MachineDefinitionUpdate> {
    if (!this.model.isVisible(context.caller, ref)) {
      throw new LibvirtAdapterError('NotFound');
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
        if (context.caller.scope !== 'all') {
          // Judged against the revision the change is applied to, never another.
          const current = await this.definitions.read(machine, signal);
          if (current.revision !== change.expectedRevision) {
            throw definitionConflict();
          }
          const errors = refusedForOwner(change, current);
          if (errors.length > 0) throw refusedChange(errors);
        }
        const outcome = await this.definitions.apply(machine, change, signal);
        if (outcome.status === 'stale') {
          throw definitionConflict();
        }
        if (outcome.status === 'invalid') {
          throw refusedChange(outcome.errors);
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
   * `definition_invalid` when the host refuses the running configuration; 403
   * `pending_reserved_hardware` when an owner would drop a change that only
   * administrators make, or one their editor does not show.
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
          await this.assertOwnerMayDiscard(machine, expectedRevision, signal);
        }
        const outcome = await this.definitions.discardPending(
          machine,
          expectedRevision,
          signal,
        );
        if (outcome.status === 'stale') {
          throw definitionConflict();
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

  private async assertOwnerMayDiscard(
    machine: MachineRef,
    expectedRevision: string,
    signal?: AbortSignal,
  ) {
    const { revision, differences } = await this.definitions.discardDifferences(
      machine,
      signal,
    );
    // Judged against the revision that is replaced, never another.
    if (revision !== expectedRevision) throw definitionConflict();
    if (ownerMayRestore(differences)) {
      const { changes } = await this.insights.pendingChanges(machine, signal);
      if (ownerSeesAllPending(changes)) return;
    }
    throw new ForbiddenException(
      errorBody(
        'pending_reserved_hardware',
        'Some waiting changes can only be dropped by an administrator.',
      ),
    );
  }
}
