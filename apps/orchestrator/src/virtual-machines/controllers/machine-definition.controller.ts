import { Body, Get, Patch, Post, HttpCode } from '@nestjs/common';
import {
  type DiscardPendingDefinition,
  discardPendingDefinitionSchema,
  type MachineDefinition,
  type MachineDefinitionPreview,
  type MachineDefinitionUpdateResponse,
  type MachineHostDevice,
  type UpdateMachineDefinition,
  updateMachineDefinitionSchema,
} from '@rebroid/core/virtual-machines/definition';
import type { MachineRef } from '@rebroid/libvirt-adapter/contracts';
import { MachineDefinitionService } from '../definition/machine-definition.service';
import {
  machineDefinitionChange,
  machineDefinitionDto,
  machineDefinitionUpdateDto,
} from '../dto/machine-definition.dto';
import { userContext } from '../lifecycle/machine-actions';
import type { Caller } from '../scope/caller';
import { CallerParam } from '../scope/caller.decorator';
import { MachineRefParam } from '../scope/host-object-ref.decorator';
import { VirtualMachinesController } from './virtual-machines-controller.decorator';

/** A machine's stored definition: resources and devices, read and edited as one revision. */
@VirtualMachinesController(
  'virtual-machines/hosts/:hostId/machines/:uuid/definition',
)
export class MachineDefinitionController {
  constructor(private readonly definitions: MachineDefinitionService) {}

  /**
   * A machine’s stored definition for the hardware editor: CPU and memory, and
   * devices with XML. Owners see disks, interfaces and graphics only. Never
   * includes console passwords. Not found when the machine is outside the
   * caller’s scope.
   */
  @Get()
  async get(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
  ): Promise<MachineDefinition> {
    return machineDefinitionDto(await this.definitions.read(caller, ref));
  }

  @Get('host-devices')
  async hostDevices(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
  ): Promise<MachineHostDevice[]> {
    return this.definitions.hostDevices(caller, ref);
  }

  @Post('preview')
  @HttpCode(200)
  async preview(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Body({ schema: updateMachineDefinitionSchema })
    dto: UpdateMachineDefinition,
  ): Promise<MachineDefinitionPreview> {
    const result = await this.definitions.preview(
      caller,
      ref,
      machineDefinitionChange(dto),
    );
    return {
      xml: result.xml,
      definition: machineDefinitionDto(result.definition),
    };
  }

  /**
   * Changes CPU, memory and devices in one redefinition of the stored
   * definition, or changes nothing. A running machine is never restarted and
   * gets the change at its next start. An owner-scoped caller may change the
   * resources of a machine they own, a disk’s bus, a network interface’s model
   * and a display’s type, and may remove those devices: every other part comes
   * back as 422 `rejected`; not found outside the caller’s scope; 409
   * `definition_conflict` when `expectedRevision` is stale or a restore is
   * running; 422 `definition_invalid` with `errors` (`deviceId`, `field`,
   * `code`) for the refused parts, or `unsupported` for a transient machine.
   */
  @Patch()
  async patch(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Body({ schema: updateMachineDefinitionSchema })
    dto: UpdateMachineDefinition,
  ): Promise<MachineDefinitionUpdateResponse> {
    return machineDefinitionUpdateDto(
      await this.definitions.edit(
        userContext(caller),
        ref,
        machineDefinitionChange(dto),
      ),
    );
  }

  /**
   * Drops the changes a running machine waits to get at its next start: the
   * configuration it runs with becomes its stored definition again. A machine
   * that is off is left as it is. 409 `definition_conflict` when
   * `expectedRevision` is stale or a restore is running; 422
   * `definition_invalid` when the host refuses the running configuration; for
   * an owner-scoped caller, 403 `pending_reserved_hardware` when a waiting
   * change is one that only administrators make.
   */
  @Post('pending/discard')
  @HttpCode(200)
  async discardPending(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Body({ schema: discardPendingDefinitionSchema })
    dto: DiscardPendingDefinition,
  ): Promise<MachineDefinitionUpdateResponse> {
    return machineDefinitionUpdateDto(
      await this.definitions.discardPending(
        userContext(caller),
        ref,
        dto.expectedRevision,
      ),
    );
  }
}
