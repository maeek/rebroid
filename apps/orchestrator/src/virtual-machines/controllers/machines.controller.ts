import { Controller, Get, Param, UseInterceptors } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { hostReadStatusDto } from '../dto/host-read-status.dto';
import {
  MachineDetailResponseDto,
  machineDetailDto,
  MachineListDto,
  machineSummaryDto,
  MachineXmlResponseDto,
} from '../dto/machine.dto';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import type { Caller } from '../scope/caller';
import { ApiCallerHeaders, CallerParam } from '../scope/caller.decorator';
import { LibvirtErrorInterceptor } from './libvirt-error.interceptor';

/** Reads of machines, scoped to the caller the BFF names in its headers. */
@ApiTags('virtual-machines')
@Controller('virtual-machines')
@RequiresFeature('feature.virtual-machines')
@UseInterceptors(LibvirtErrorInterceptor)
@ApiCallerHeaders()
export class MachinesController {
  constructor(private readonly model: InventoryReadModel) {}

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
          this.model.ownerOf({ hostId: machine.hostId, uuid: machine.uuid }),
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
      machine: machineDetailDto(machine, this.model.ownerOf({ hostId, uuid })),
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
}
