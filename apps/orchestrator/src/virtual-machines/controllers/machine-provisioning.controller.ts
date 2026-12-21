import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { VIRTUAL_MACHINES_FEATURE } from '../../feature-flags/feature-flag.registry';
import { hostReadStatusDto } from '../dto/host-read-status.dto';
import {
  networkDto,
  storagePoolDto,
  volumeDto,
} from '../dto/host-inventory.dto';
import { MachineActionResponseDto } from '../dto/machine-action.dto';
import {
  CreateMachineDto,
  CreateMachineFromTemplateDto,
  CreationOptionsDto,
  DeleteMachineDto,
  DeleteMachineResponseDto,
  MachineXmlPreviewDto,
  PreviewMachineXmlDto,
  RemovalPlanDto,
} from '../dto/machine-provisioning.dto';
import { machineSummaryDto } from '../dto/machine.dto';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import {
  type MachineActionResult,
  userContext,
} from '../lifecycle/machine-actions';
import { MachineProvisioningService } from '../provisioning/machine-provisioning.service';
import type { Caller } from '../scope/caller';
import { ApiCallerHeaders, CallerParam } from '../scope/caller.decorator';
import {
  ApiOpenMachineQuota,
  OpenMachineQuota,
} from '../scope/open-machine-quota.decorator';
import { LibvirtErrorInterceptor } from './libvirt-error.interceptor';

/** Creating and deleting machines, for the caller the BFF names in its headers. */
@ApiTags('virtual-machines')
@Controller('virtual-machines')
@RequiresFeature(VIRTUAL_MACHINES_FEATURE)
@UseInterceptors(LibvirtErrorInterceptor)
@ApiCallerHeaders()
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
  @ApiOkResponse({ type: CreationOptionsDto })
  async creationOptions(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
  ): Promise<CreationOptionsDto> {
    const options = await this.provisioning.creationOptions(caller, hostId);
    return {
      host: hostReadStatusDto(options.host),
      capabilities: options.capabilities,
      presets: options.presets,
      pools: options.pools.map(storagePoolDto),
      volumes: options.volumes.map(volumeDto),
      networks: options.networks.map(networkDto),
    };
  }

  @Post('hosts/:hostId/machines/preview')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'The domain XML a recipe makes, to read or edit before creating. Forbidden outside the `all` scope; 400 for a recipe that cannot become a machine.',
  })
  @ApiOkResponse({ type: MachineXmlPreviewDto })
  async preview(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Body() dto: PreviewMachineXmlDto,
  ): Promise<MachineXmlPreviewDto> {
    return {
      xml: await this.provisioning.previewXml(caller, hostId, dto),
    };
  }

  @Post('hosts/:hostId/machines')
  @HttpCode(201)
  @ApiOperation({
    summary:
      'Creates a machine from a recipe (or from the XML its preview made, edited), with its disk, and starts it when asked. Forbidden outside the `all` scope; 409 when the name or a volume name is taken or a start would pass the open-machine limit.',
  })
  @ApiOpenMachineQuota()
  @ApiCreatedResponse({ type: MachineActionResponseDto })
  async create(
    @CallerParam() caller: Caller,
    @OpenMachineQuota() maxOpenMachines: number | undefined,
    @Param('hostId') hostId: string,
    @Body() dto: CreateMachineDto,
  ): Promise<MachineActionResponseDto> {
    return this.respond(
      await this.provisioning.createFromRecipe(
        userContext(caller, maxOpenMachines),
        {
          hostId,
          name: dto.name,
          displayName: dto.displayName ?? null,
          ownerUserId: dto.ownerUserId ?? null,
          recipe: dto.recipe,
          xml: dto.xml ?? null,
          start: dto.start,
        },
      ),
    );
  }

  @Post('templates/:templateId/machines')
  @HttpCode(201)
  @ApiOperation({
    summary:
      'Creates a machine from a template, owned by the caller, and starts it when asked. Not found for a template the caller cannot use; 409 when the caller already has the template’s limit of machines or a start would pass the open-machine limit.',
  })
  @ApiOpenMachineQuota()
  @ApiCreatedResponse({ type: MachineActionResponseDto })
  async createFromTemplate(
    @CallerParam() caller: Caller,
    @OpenMachineQuota() maxOpenMachines: number | undefined,
    @Param('templateId') templateId: string,
    @Body() dto: CreateMachineFromTemplateDto,
  ): Promise<MachineActionResponseDto> {
    return this.respond(
      await this.provisioning.createFromTemplate(
        userContext(caller, maxOpenMachines),
        { templateId, displayName: dto.displayName ?? null, start: dto.start },
      ),
    );
  }

  @Get('hosts/:hostId/machines/:uuid/removal')
  @ApiOperation({
    summary:
      'The machine’s disks and the volumes behind them, with which the caller may delete along with it. Not found when the machine is outside the caller’s scope.',
  })
  @ApiOkResponse({ type: RemovalPlanDto })
  async removalPlan(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
  ): Promise<RemovalPlanDto> {
    return {
      disks: await this.provisioning.removalPlan(caller, {
        hostId,
        uuid: uuid.toLowerCase(),
      }),
    };
  }

  @Post('hosts/:hostId/machines/:uuid/delete')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Deletes a machine with its snapshot metadata, then the volumes asked for. Not found when the machine is outside the caller’s scope; 409 when it runs and `forceOff` is false; 403 for a volume the caller may not delete.',
  })
  @ApiOkResponse({ type: DeleteMachineResponseDto })
  async remove(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
    @Body() dto: DeleteMachineDto,
  ): Promise<DeleteMachineResponseDto> {
    const { host, report } = await this.provisioning.remove(
      userContext(caller),
      { hostId, uuid },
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
  }: MachineActionResult): MachineActionResponseDto {
    return {
      host: hostReadStatusDto(host),
      machine: machineSummaryDto(
        machine,
        this.model.annotationOf({ hostId: machine.hostId, uuid: machine.uuid }),
      ),
    };
  }
}
