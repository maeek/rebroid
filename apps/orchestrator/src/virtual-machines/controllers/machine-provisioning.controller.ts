import { Body, Get, HttpCode, Param, Post } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
} from '@nestjs/swagger';
import {
  type CreateMachine,
  type CreateMachineFromTemplate,
  createMachineFromTemplateSchema,
  type CreateMachineResponse,
  createMachineResponseSchema,
  createMachineSchema,
  type CreationOptions,
  creationOptionsSchema,
  type DeleteMachine,
  type DeleteMachineResponse,
  deleteMachineResponseSchema,
  deleteMachineSchema,
  type ImportMachine,
  importMachineSchema,
  type MachineImportPlan,
  machineImportPlanSchema,
  type MachineXmlPreview,
  machineXmlPreviewSchema,
  type PlanMachineImport,
  planMachineImportSchema,
  type PreviewMachineXml,
  previewMachineXmlSchema,
  type RemovalPlan,
  removalPlanSchema,
} from '@rebroid/core/virtual-machines/provisioning';
import type { MachineRef } from '@rebroid/libvirt-adapter/contracts';
import { hostReadStatusDto } from '../dto/host-read-status.dto';
import { machineSummaryDto } from '../dto/machine.dto';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import { userContext } from '../lifecycle/machine-actions';
import {
  type MachineCreateResult,
  MachineProvisioningService,
} from '../provisioning/machine-provisioning.service';
import type { Caller } from '../scope/caller';
import { CallerParam } from '../scope/caller.decorator';
import { MachineRefParam } from '../scope/host-object-ref.decorator';
import {
  ApiOpenMachineQuota,
  OpenMachineQuota,
} from '../../open-machine-ledger/contracts/open-machine-quota.decorator';
import { VirtualMachinesController } from './virtual-machines-controller.decorator';

/** Creating and deleting machines, for the caller the BFF names in its headers. */
@VirtualMachinesController('virtual-machines')
export class MachineProvisioningController {
  constructor(
    private readonly provisioning: MachineProvisioningService,
    private readonly model: InventoryReadModel,
  ) {}

  @Get('hosts/:hostId/creation-options')
  @ApiOperation({
    summary:
      'What the host offers a new machine: its capabilities, the OS presets, running pools with their volumes, and networks. Forbidden outside the `all` scope.',
  })
  @ApiOkResponse({ standardSchema: creationOptionsSchema })
  async creationOptions(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
  ): Promise<CreationOptions> {
    const options = await this.provisioning.creationOptions(caller, hostId);
    return {
      host: hostReadStatusDto(options.host),
      capabilities: options.capabilities,
      presets: options.presets,
      pools: options.pools,
      volumes: options.volumes,
      networks: options.networks,
    };
  }

  @Post('hosts/:hostId/machines/preview')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'The domain XML a recipe makes, to read or edit before creating. Forbidden outside the `all` scope; 400 for a recipe that cannot become a machine.',
  })
  @ApiOkResponse({ standardSchema: machineXmlPreviewSchema })
  async preview(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Body({ schema: previewMachineXmlSchema }) dto: PreviewMachineXml,
  ): Promise<MachineXmlPreview> {
    return {
      xml: await this.provisioning.previewXml(caller, hostId, dto),
    };
  }

  @Post('hosts/:hostId/machines')
  @HttpCode(201)
  @ApiOperation({
    summary:
      'Creates a machine from a recipe (or from the XML its preview made, edited), with its disk, and starts it when asked. Forbidden outside the `all` scope; 409 when the name or a volume name is taken or a start would pass the open-machine limit. A failed autostart is reported in `incomplete`.',
  })
  @ApiOpenMachineQuota()
  @ApiCreatedResponse({ standardSchema: createMachineResponseSchema })
  async create(
    @CallerParam() caller: Caller,
    @OpenMachineQuota() maxOpenMachines: number | undefined,
    @Param('hostId') hostId: string,
    @Body({ schema: createMachineSchema }) dto: CreateMachine,
  ): Promise<CreateMachineResponse> {
    return this.respond(
      await this.provisioning.createFromRecipe(
        userContext(caller, maxOpenMachines),
        {
          hostId,
          name: dto.name,
          displayName: dto.displayName ?? null,
          color: dto.color ?? null,
          ownerUserId: dto.ownerUserId ?? null,
          recipe: dto.recipe,
          xml: dto.xml ?? null,
          start: dto.start,
        },
      ),
    );
  }

  @Post('hosts/:hostId/machines/import/plan')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'What a libvirt domain XML from elsewhere becomes on the host: which disks and networks it finds, what reaches out of the machine and what is changed. Changes nothing. Forbidden outside the `all` scope; 422 for a file that cannot be a machine here.',
  })
  @ApiOkResponse({ standardSchema: machineImportPlanSchema })
  async planImport(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Body({ schema: planMachineImportSchema }) dto: PlanMachineImport,
  ): Promise<MachineImportPlan> {
    const plan = await this.provisioning.planImport(caller, hostId, dto.xml);
    return { ...plan, host: hostReadStatusDto(plan.host) };
  }

  @Post('hosts/:hostId/machines/import')
  @HttpCode(201)
  @ApiOperation({
    summary:
      'Defines the machine of a libvirt domain XML, with the disks it names, and starts it when asked. The UUID and the MAC addresses are kept unless a machine has them. Forbidden outside the `all` scope; 409 when the name is taken or a start would pass the open-machine limit; 422 when the host cannot take the definition.',
  })
  @ApiOpenMachineQuota()
  @ApiCreatedResponse({ standardSchema: createMachineResponseSchema })
  async importMachine(
    @CallerParam() caller: Caller,
    @OpenMachineQuota() maxOpenMachines: number | undefined,
    @Param('hostId') hostId: string,
    @Body({ schema: importMachineSchema }) dto: ImportMachine,
  ): Promise<CreateMachineResponse> {
    return this.respond(
      await this.provisioning.importMachine(
        userContext(caller, maxOpenMachines),
        {
          hostId,
          xml: dto.xml,
          name: dto.name,
          displayName: dto.displayName ?? null,
          color: dto.color ?? null,
          ownerUserId: dto.ownerUserId ?? null,
          start: dto.start,
        },
      ),
    );
  }

  @Post('templates/:templateId/machines')
  @HttpCode(201)
  @ApiOperation({
    summary:
      'Creates a machine from a template, owned by the caller, and starts it when asked. Not found for a template the caller cannot use; 409 when the caller already has the template’s limit of machines or a start would pass the open-machine limit. A failed autostart is reported in `incomplete`.',
  })
  @ApiOpenMachineQuota()
  @ApiCreatedResponse({ standardSchema: createMachineResponseSchema })
  async createFromTemplate(
    @CallerParam() caller: Caller,
    @OpenMachineQuota() maxOpenMachines: number | undefined,
    @Param('templateId') templateId: string,
    @Body({ schema: createMachineFromTemplateSchema })
    dto: CreateMachineFromTemplate,
  ): Promise<CreateMachineResponse> {
    return this.respond(
      await this.provisioning.createFromTemplate(
        userContext(caller, maxOpenMachines),
        {
          templateId,
          displayName: dto.displayName ?? null,
          color: dto.color ?? null,
          start: dto.start,
        },
      ),
    );
  }

  @Get('hosts/:hostId/machines/:uuid/removal')
  @ApiOperation({
    summary:
      'The machine’s disks and the volumes behind them, with which the caller may delete along with it. Not found when the machine is outside the caller’s scope.',
  })
  @ApiOkResponse({ standardSchema: removalPlanSchema })
  async removalPlan(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
  ): Promise<RemovalPlan> {
    return { disks: await this.provisioning.removalPlan(caller, ref) };
  }

  @Post('hosts/:hostId/machines/:uuid/delete')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Deletes a machine with its snapshot metadata, then the volumes asked for. Not found when the machine is outside the caller’s scope; 409 when it runs and `forceOff` is false; 403 for a volume the caller may not delete.',
  })
  @ApiOkResponse({ standardSchema: deleteMachineResponseSchema })
  async remove(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Body({ schema: deleteMachineSchema }) dto: DeleteMachine,
  ): Promise<DeleteMachineResponse> {
    const { host, report } = await this.provisioning.remove(
      userContext(caller),
      ref,
      {
        volumes: dto.volumes.map(({ poolUuid, volume }) => ({
          poolUuid: poolUuid.toLowerCase(),
          volume,
        })),
        forceOff: dto.forceOff,
      },
    );
    return { host: hostReadStatusDto(host), ...report };
  }

  private respond({
    host,
    machine,
    incomplete,
  }: MachineCreateResult): CreateMachineResponse {
    return {
      host: hostReadStatusDto(host),
      machine: machineSummaryDto(
        machine,
        this.model.annotationOf({ hostId: machine.hostId, uuid: machine.uuid }),
      ),
      incomplete,
    };
  }
}
