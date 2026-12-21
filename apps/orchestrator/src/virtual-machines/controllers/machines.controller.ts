import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  UseInterceptors,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import {
  AssignMachineOwnerDto,
  MachineAnnotationDto,
  machineAnnotationDto,
  UpdateMachineMetadataDto,
} from '../dto/machine-metadata.dto';
import {
  MachineStatsResponseDto,
  machineStatsDto,
} from '../dto/machine-stats.dto';
import { PulsesRequestDto, PulsesResponseDto } from '../dto/pulses.dto';
import { PulseHistoryService } from '../pulses/pulse-history.service';
import { hostReadStatusDto } from '../dto/host-read-status.dto';
import {
  MachineDetailResponseDto,
  machineDetailDto,
  MachineListDto,
  machineSummaryDto,
  MachineXmlResponseDto,
} from '../dto/machine.dto';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import { MachineMetadataService } from '../metadata/machine-metadata.service';
import type { Caller } from '../scope/caller';
import { ApiCallerHeaders, CallerParam } from '../scope/caller.decorator';
import { LibvirtErrorInterceptor } from './libvirt-error.interceptor';
import { VIRTUAL_MACHINES_FEATURE } from '../../feature-flags/feature-flag.registry';

/** Reads of machines, scoped to the caller the BFF names in its headers. */
@ApiTags('virtual-machines')
@Controller('virtual-machines')
@RequiresFeature(VIRTUAL_MACHINES_FEATURE)
@UseInterceptors(LibvirtErrorInterceptor)
@ApiCallerHeaders()
export class MachinesController {
  constructor(
    private readonly model: InventoryReadModel,
    private readonly metadata: MachineMetadataService,
    private readonly pulseHistory: PulseHistoryService,
  ) {}

  @Get('machines')
  @ApiOperation({
    summary:
      'The caller’s machines on every host, with each host’s availability and freshness.',
  })
  @ApiOkResponse({ type: MachineListDto })
  list(@CallerParam() caller: Caller): MachineListDto {
    const { hosts, machines } = this.model.listMachines(caller);
    return {
      hosts: hosts.map(hostReadStatusDto),
      machines: machines.map((machine) =>
        machineSummaryDto(
          machine,
          this.model.annotationOf({
            hostId: machine.hostId,
            uuid: machine.uuid,
          }),
        ),
      ),
    };
  }

  @Get('hosts/:hostId/machines/:uuid')
  @ApiOperation({
    summary:
      'A machine with its disks, interfaces and graphics, read from the host. Not found when the machine is outside the caller’s scope.',
  })
  @ApiOkResponse({ type: MachineDetailResponseDto })
  async get(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
  ): Promise<MachineDetailResponseDto> {
    const { host, machine } = await this.model.getMachine(caller, {
      hostId,
      uuid,
    });
    return {
      host: hostReadStatusDto(host),
      machine: machineDetailDto(
        machine,
        this.model.annotationOf({ hostId, uuid }),
      ),
    };
  }

  @Get('hosts/:hostId/machines/:uuid/xml')
  @ApiOperation({
    summary:
      'A machine’s XML without secrets such as console passwords, read from the host.',
  })
  @ApiOkResponse({ type: MachineXmlResponseDto })
  async xml(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
  ): Promise<MachineXmlResponseDto> {
    const { host, xml } = await this.model.getMachineXml(caller, {
      hostId,
      uuid,
    });
    return { host: hostReadStatusDto(host), xml };
  }

  @Get('hosts/:hostId/machines/:uuid/stats')
  @ApiOperation({
    summary:
      'One sample of a machine’s live statistics (CPU time, memory, disk and network counters) from libvirt. The stats are null while the machine is not running.',
  })
  @ApiOkResponse({ type: MachineStatsResponseDto })
  async stats(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
  ): Promise<MachineStatsResponseDto> {
    const { host, stats } = await this.model.getMachineStats(caller, {
      hostId,
      uuid,
    });
    this.pulseHistory.recordMachine(hostId, uuid, stats);
    return {
      host: hostReadStatusDto(host),
      stats: stats ? machineStatsDto(stats) : null,
    };
  }

  @Post('pulses')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'The last two minutes of CPU and memory of up to 60 machines and 20 hosts, from samples Rebroid keeps while they are watched. Reading never calls libvirt itself, except the first read of a host. Leaves out machines the caller may not see, and hosts unless the caller sees every machine.',
  })
  @ApiOkResponse({ type: PulsesResponseDto })
  pulses(
    @CallerParam() caller: Caller,
    @Body() body: PulsesRequestDto,
  ): Promise<PulsesResponseDto> {
    return this.pulseHistory.read(caller, body);
  }

  @Put('hosts/:hostId/machines/:uuid/metadata')
  @ApiOperation({
    summary:
      'Replaces a machine’s tags and note. For its owner or `all`; the machine must be in a connected host’s snapshot.',
  })
  @ApiOkResponse({ type: MachineAnnotationDto })
  async putMetadata(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
    @Body() dto: UpdateMachineMetadataDto,
  ): Promise<MachineAnnotationDto> {
    return machineAnnotationDto(
      hostId,
      uuid,
      await this.metadata.updateMetadata(caller, { hostId, uuid }, dto),
    );
  }

  @Put('hosts/:hostId/machines/:uuid/owner')
  @ApiOperation({
    summary:
      'Assigns, transfers or removes a machine’s owner. Only for `all`; the machine must be in a connected host’s snapshot.',
  })
  @ApiOkResponse({ type: MachineAnnotationDto })
  async putOwner(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
    @Body() dto: AssignMachineOwnerDto,
  ): Promise<MachineAnnotationDto> {
    return machineAnnotationDto(
      hostId,
      uuid,
      await this.metadata.assignOwner(
        caller,
        { hostId, uuid },
        dto.ownerUserId,
      ),
    );
  }
}
