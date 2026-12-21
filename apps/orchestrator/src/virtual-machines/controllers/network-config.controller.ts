import {
  Body,
  Controller,
  Get,
  Param,
  Put,
  UseInterceptors,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { VIRTUAL_MACHINES_FEATURE } from '../../feature-flags/feature-flag.registry';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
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
import { ApiCallerHeaders, CallerParam } from '../scope/caller.decorator';
import { LibvirtErrorInterceptor } from './libvirt-error.interceptor';

/** A network's stored definition and its DHCP leases. Only for the `all` scope. */
@ApiTags('virtual-machines')
@Controller('virtual-machines/hosts/:hostId/networks/:uuid')
@RequiresFeature(VIRTUAL_MACHINES_FEATURE)
@UseInterceptors(LibvirtErrorInterceptor)
@ApiCallerHeaders()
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
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
  ): Promise<NetworkConfigDto> {
    return networkConfigDto(await this.config.read(caller, { hostId, uuid }));
  }

  @Put('config')
  @ApiOperation({
    summary:
      'Stores new settings or XML for a network. A running network takes lease, range, DNS host and port group changes at once and the rest when it restarts. 409 `definition_conflict` for a stale revision; 422 `definition_invalid` with `errors`.',
  })
  @ApiOkResponse({ type: NetworkConfigUpdateResponseDto })
  async update(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
    @Body() dto: UpdateNetworkConfigDto,
  ): Promise<NetworkConfigUpdateResponseDto> {
    const { config, live } = await this.config.update(
      caller,
      { hostId, uuid },
      {
        expectedRevision: dto.expectedRevision,
        ...(dto.settings ? { settings: networkSettingsOf(dto.settings) } : {}),
        ...(dto.xml !== undefined ? { xml: dto.xml } : {}),
      },
    );
    return { config: networkConfigDto(config), live };
  }

  @Get('dhcp-leases')
  @ApiOperation({ summary: 'The leases the network’s DHCP server handed out.' })
  @ApiOkResponse({ type: NetworkDhcpLeaseListDto })
  async leases(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
  ): Promise<NetworkDhcpLeaseListDto> {
    const leases = await this.config.leases(caller, { hostId, uuid });
    return { leases: leases.map(networkDhcpLeaseDto) };
  }
}
