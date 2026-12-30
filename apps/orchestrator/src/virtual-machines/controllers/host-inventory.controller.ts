import { Get, Param } from '@nestjs/common';
import { ApiOkResponse, ApiOperation } from '@nestjs/swagger';
import type { StoragePoolRef } from '@rebroid/libvirt-adapter/contracts';
import {
  type MachineHardwareList,
  machineHardwareListSchema,
} from '@rebroid/core/virtual-machines/machines';
import {
  type NetworkList,
  networkListSchema,
} from '@rebroid/core/virtual-machines/networks';
import {
  type StoragePoolList,
  storagePoolListSchema,
  type VolumeList,
  volumeListSchema,
} from '@rebroid/core/virtual-machines/storage';
import { hostReadStatusDto } from '../dto/host-read-status.dto';
import { machineHardwareDto } from '../dto/machine.dto';
import { GuestToolsService } from '../guest-tools/guest-tools.service';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import type { Caller } from '../scope/caller';
import { CallerParam } from '../scope/caller.decorator';
import { StoragePoolRefParam } from '../scope/host-object-ref.decorator';
import { VirtualMachinesController } from './virtual-machines-controller.decorator';

/** Networks, storage pools and volumes of a host. Only for the `all` scope. */
@VirtualMachinesController('virtual-machines/hosts/:hostId')
export class HostInventoryController {
  constructor(
    private readonly model: InventoryReadModel,
    private readonly guestTools: GuestToolsService,
  ) {}

  @Get('networks')
  @ApiOperation({ summary: 'A host’s networks.' })
  @ApiOkResponse({ standardSchema: networkListSchema })
  networks(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
  ): NetworkList {
    const { host, networks } = this.model.listNetworks(caller, hostId);
    return {
      host: hostReadStatusDto(host),
      networks,
    };
  }

  @Get('machine-hardware')
  @ApiOperation({
    summary:
      'The disks and interfaces of every machine on a host, from the kept snapshot, to find what uses a network or volume.',
  })
  @ApiOkResponse({ standardSchema: machineHardwareListSchema })
  machineHardware(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
  ): MachineHardwareList {
    const { host, machines } = this.model.listMachineHardware(caller, hostId);
    return {
      host: hostReadStatusDto(host),
      machines: machines.map(machineHardwareDto),
    };
  }

  @Get('storage-pools')
  @ApiOperation({ summary: 'A host’s storage pools.' })
  @ApiOkResponse({ standardSchema: storagePoolListSchema })
  pools(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
  ): StoragePoolList {
    const { host, pools } = this.model.listStoragePools(caller, hostId);
    return { host: hostReadStatusDto(host), pools };
  }

  @Get('storage-pools/:poolUuid/volumes')
  @ApiOperation({
    summary:
      'The volumes of a pool, read from the host on first request and kept current by pool events.',
  })
  @ApiOkResponse({ standardSchema: volumeListSchema })
  async volumes(
    @CallerParam() caller: Caller,
    @StoragePoolRefParam() ref: StoragePoolRef,
  ): Promise<VolumeList> {
    const { host, volumes, refreshedAt } = await this.model.listVolumes(
      caller,
      ref.hostId,
      ref.uuid,
    );
    return {
      host: hostReadStatusDto(host),
      poolUuid: ref.uuid,
      volumes,
      guestTools: await this.guestTools.approvedIn(ref),
      refreshedAt: refreshedAt?.toISOString() ?? null,
    };
  }
}
