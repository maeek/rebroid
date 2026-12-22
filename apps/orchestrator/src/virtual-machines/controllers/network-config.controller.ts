import { Body, Get, Put } from '@nestjs/common';
import { ApiOkResponse, ApiOperation } from '@nestjs/swagger';
import {
  type NetworkConfig,
  networkConfigSchema,
  type NetworkConfigUpdateResponse,
  networkConfigUpdateResponseSchema,
  type NetworkDhcpLeaseList,
  networkDhcpLeaseListSchema,
  type UpdateNetworkConfig,
  updateNetworkConfigSchema,
} from '@rebroid/core/virtual-machines/networks';
import type {
  NetworkRef,
  NetworkSettings,
} from '@rebroid/libvirt-adapter/contracts';
import { NetworkConfigService } from '../networks/network-config.service';
import type { Caller } from '../scope/caller';
import { CallerParam } from '../scope/caller.decorator';
import { NetworkRefParam } from '../scope/host-object-ref.decorator';
import { VirtualMachinesController } from './virtual-machines-controller.decorator';

/** The settings of a request: an emptied field is null, and a MAC address in lower case as libvirt stores it. */
const networkSettingsOf = ({
  forward,
  bridge,
  domain,
  ips,
  ...settings
}: NonNullable<UpdateNetworkConfig['settings']>): NetworkSettings => ({
  ...settings,
  forward: { ...forward, device: forward.device || null },
  bridge: { ...bridge, name: bridge.name || null },
  domain: { ...domain, name: domain.name || null },
  ips: ips.map((ip) => ({
    ...ip,
    dhcp: ip.dhcp && {
      ...ip.dhcp,
      hosts: ip.dhcp.hosts.map((host) => ({
        ...host,
        mac: host.mac?.toLowerCase() || null,
        name: host.name || null,
      })),
    },
  })),
});

/** A network's stored definition and its DHCP leases. Only for the `all` scope. */
@VirtualMachinesController('virtual-machines/hosts/:hostId/networks/:uuid')
export class NetworkConfigController {
  constructor(private readonly config: NetworkConfigService) {}

  @Get('config')
  @ApiOperation({
    summary:
      'A network’s stored definition: its XML, revision and structured settings, and whether the running network differs.',
  })
  @ApiOkResponse({ standardSchema: networkConfigSchema })
  async read(
    @CallerParam() caller: Caller,
    @NetworkRefParam() ref: NetworkRef,
  ): Promise<NetworkConfig> {
    return this.config.read(caller, ref);
  }

  @Put('config')
  @ApiOperation({
    summary:
      'Stores new settings or XML for a network. A running network takes lease, range, DNS host and port group changes at once and the rest when it restarts. 409 `definition_conflict` for a stale revision; 422 `definition_invalid` with `errors`.',
  })
  @ApiOkResponse({ standardSchema: networkConfigUpdateResponseSchema })
  async update(
    @CallerParam() caller: Caller,
    @NetworkRefParam() ref: NetworkRef,
    @Body({ schema: updateNetworkConfigSchema }) dto: UpdateNetworkConfig,
  ): Promise<NetworkConfigUpdateResponse> {
    return this.config.update(caller, ref, {
      ...dto,
      settings: dto.settings && networkSettingsOf(dto.settings),
    });
  }

  @Get('dhcp-leases')
  @ApiOperation({ summary: 'The leases the network’s DHCP server handed out.' })
  @ApiOkResponse({ standardSchema: networkDhcpLeaseListSchema })
  async leases(
    @CallerParam() caller: Caller,
    @NetworkRefParam() ref: NetworkRef,
  ): Promise<NetworkDhcpLeaseList> {
    return { leases: await this.config.leases(caller, ref) };
  }
}
