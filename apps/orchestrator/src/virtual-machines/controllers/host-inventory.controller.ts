import { Controller, Get, Param, UseInterceptors } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import {
  networkDto,
  NetworkListDto,
  storagePoolDto,
  StoragePoolListDto,
  volumeDto,
  VolumeListDto,
} from '../dto/host-inventory.dto';
import { hostReadStatusDto } from '../dto/host-read-status.dto';
import { machineHardwareDto, MachineHardwareListDto } from '../dto/machine.dto';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import type { Caller } from '../scope/caller';
import { ApiCallerHeaders, CallerParam } from '../scope/caller.decorator';
import { LibvirtErrorInterceptor } from './libvirt-error.interceptor';
import { VIRTUAL_MACHINES_FEATURE } from '../../feature-flags/feature-flag.registry';

/** Networks, storage pools and volumes of a host. Only for the `all` scope. */
@ApiTags('virtual-machines')
@Controller('virtual-machines/hosts/:hostId')
@RequiresFeature(VIRTUAL_MACHINES_FEATURE)
@UseInterceptors(LibvirtErrorInterceptor)
@ApiCallerHeaders()
export class HostInventoryController {
  constructor(private readonly model: InventoryReadModel) {}

  @Get('networks')
  @ApiOperation({ summary: 'A host’s networks.' })
  @ApiOkResponse({ type: NetworkListDto })
  networks(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
  ): NetworkListDto {
    const { host, networks } = this.model.listNetworks(caller, hostId);
    return {
      host: hostReadStatusDto(host),
      networks: networks.map(networkDto),
    };
  }

  @Get('machine-hardware')
  @ApiOperation({
    summary:
      'The disks and interfaces of every machine on a host, from the kept snapshot, to find what uses a network or volume.',
  })
  @ApiOkResponse({ type: MachineHardwareListDto })
  machineHardware(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
  ): MachineHardwareListDto {
    const { host, machines } = this.model.listMachineHardware(caller, hostId);
    return {
      host: hostReadStatusDto(host),
      machines: machines.map(machineHardwareDto),
    };
  }

  @Get('storage-pools')
  @ApiOperation({ summary: 'A host’s storage pools.' })
  @ApiOkResponse({ type: StoragePoolListDto })
  pools(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
  ): StoragePoolListDto {
    const { host, pools } = this.model.listStoragePools(caller, hostId);
    return { host: hostReadStatusDto(host), pools: pools.map(storagePoolDto) };
  }

  @Get('storage-pools/:poolUuid/volumes')
  @ApiOperation({
    summary:
      'The volumes of a pool, read from the host on first request and kept current by pool events.',
  })
  @ApiOkResponse({ type: VolumeListDto })
  async volumes(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('poolUuid') poolUuid: string,
  ): Promise<VolumeListDto> {
    const { host, volumes, refreshedAt } = await this.model.listVolumes(
      caller,
      hostId,
      poolUuid,
    );
    return {
      host: hostReadStatusDto(host),
      poolUuid,
      volumes: volumes.map(volumeDto),
      refreshedAt: refreshedAt?.toISOString() ?? null,
    };
  }
}
