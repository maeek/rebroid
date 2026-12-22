import { Body, Get, Put } from '@nestjs/common';
import { ApiOkResponse, ApiOperation } from '@nestjs/swagger';
import type { NetworkRef } from '../../libvirt/contracts/libvirt-network';
import {
  NetworkConfigDto,
  NetworkConfigUpdateResponseDto,
  NetworkDhcpLeaseListDto,
  UpdateNetworkConfigDto,
  networkConfigDto,
  networkDhcpLeaseDto,
  networkSettingsOf,
} from '../dto/network-config.dto';
import { NetworkConfigService } from '../networks/network-config.service';
import type { Caller } from '../scope/caller';
import { CallerParam } from '../scope/caller.decorator';
import { NetworkRefParam } from '../scope/host-object-ref.decorator';
import { VirtualMachinesController } from './virtual-machines-controller.decorator';

/** A network's stored definition and its DHCP leases. Only for the `all` scope. */
@VirtualMachinesController('virtual-machines/hosts/:hostId/networks/:uuid')
export class NetworkConfigController {
  constructor(private readonly config: NetworkConfigService) {}

  @Get('config')
  @ApiOperation({
    summary:
      'A network’s stored definition: its XML, revision and structured settings, and whether the running network differs.',
  })
  @ApiOkResponse({ type: NetworkConfigDto })
  async read(
    @CallerParam() caller: Caller,
    @NetworkRefParam() ref: NetworkRef,
  ): Promise<NetworkConfigDto> {
    return networkConfigDto(await this.config.read(caller, ref));
  }

  @Put('config')
  @ApiOperation({
    summary:
      'Stores new settings or XML for a network. A running network takes lease, range, DNS host and port group changes at once and the rest when it restarts. 409 `definition_conflict` for a stale revision; 422 `definition_invalid` with `errors`.',
  })
  @ApiOkResponse({ type: NetworkConfigUpdateResponseDto })
  async update(
    @CallerParam() caller: Caller,
    @NetworkRefParam() ref: NetworkRef,
    @Body() dto: UpdateNetworkConfigDto,
  ): Promise<NetworkConfigUpdateResponseDto> {
    const { config, live } = await this.config.update(caller, ref, {
      expectedRevision: dto.expectedRevision,
      ...(dto.settings ? { settings: networkSettingsOf(dto.settings) } : {}),
      ...(dto.xml !== undefined ? { xml: dto.xml } : {}),
    });
    return { config: networkConfigDto(config), live };
  }

  @Get('dhcp-leases')
  @ApiOperation({ summary: 'The leases the network’s DHCP server handed out.' })
  @ApiOkResponse({ type: NetworkDhcpLeaseListDto })
  async leases(
    @CallerParam() caller: Caller,
    @NetworkRefParam() ref: NetworkRef,
  ): Promise<NetworkDhcpLeaseListDto> {
    const leases = await this.config.leases(caller, ref);
    return { leases: leases.map(networkDhcpLeaseDto) };
  }
}
