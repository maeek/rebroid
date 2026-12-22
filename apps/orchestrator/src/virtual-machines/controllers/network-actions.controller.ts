import {
  Body,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
} from '@nestjs/swagger';
import type { NetworkRef } from '../../libvirt/contracts/libvirt-network';
import { hostReadStatusDto } from '../dto/host-read-status.dto';
import { networkDto } from '../dto/host-inventory.dto';
import {
  CreateNetworkDto,
  CreateNetworkResponseDto,
  NetworkActionResponseDto,
  NetworkXmlResponseDto,
  SetNetworkAutostartDto,
} from '../dto/network-action.dto';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import {
  type NetworkActionResult,
  type NetworkPowerAction,
  networkPowerActions,
  NetworkActionsService,
} from '../lifecycle/network-actions.service';
import type { Caller } from '../scope/caller';
import { CallerParam } from '../scope/caller.decorator';
import { NetworkRefParam } from '../scope/host-object-ref.decorator';
import { VirtualMachinesController } from './virtual-machines-controller.decorator';

const isPowerAction = (value: string): value is NetworkPowerAction =>
  (networkPowerActions as readonly string[]).includes(value);

/** Start, stop, autostart and XML of a host's networks. Only for the `all` scope. */
@VirtualMachinesController('virtual-machines/hosts/:hostId/networks')
export class NetworkActionsController {
  constructor(
    private readonly actions: NetworkActionsService,
    private readonly model: InventoryReadModel,
  ) {}

  @Post()
  @ApiOperation({
    summary:
      'Defines a NAT or isolated network and optionally starts it. 409 when the name is taken; 400 when the settings are not valid.',
  })
  @ApiCreatedResponse({ type: CreateNetworkResponseDto })
  async create(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Body() dto: CreateNetworkDto,
  ): Promise<CreateNetworkResponseDto> {
    const { host, network, incomplete } = await this.actions.create(
      caller,
      hostId,
      dto,
    );
    return {
      host: hostReadStatusDto(host),
      network: networkDto(network),
      incomplete,
    };
  }

  @Delete(':uuid')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Removes a stopped network’s definition. 409 while the network is active.',
  })
  @ApiNoContentResponse()
  async remove(
    @CallerParam() caller: Caller,
    @NetworkRefParam() ref: NetworkRef,
  ): Promise<void> {
    await this.actions.remove(caller, ref);
  }

  @Get(':uuid/xml')
  @ApiOperation({ summary: 'A network’s XML, read from the host.' })
  @ApiOkResponse({ type: NetworkXmlResponseDto })
  async xml(
    @CallerParam() caller: Caller,
    @NetworkRefParam() ref: NetworkRef,
  ): Promise<NetworkXmlResponseDto> {
    const { host, xml } = await this.model.getNetworkXml(caller, ref);
    return { host: hostReadStatusDto(host), xml };
  }

  @Post(':uuid/actions/:action')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Starts, stops or restarts a network and returns it read again. 409 when the network is already in that state (restart needs a running network).',
  })
  @ApiParam({ name: 'action', enum: networkPowerActions })
  @ApiOkResponse({ type: NetworkActionResponseDto })
  async act(
    @CallerParam() caller: Caller,
    @NetworkRefParam() ref: NetworkRef,
    @Param('action') action: string,
  ): Promise<NetworkActionResponseDto> {
    if (!isPowerAction(action)) throw new NotFoundException();
    return this.respond(await this.actions.perform(caller, ref, action));
  }

  @Put(':uuid/autostart')
  @ApiOperation({
    summary:
      'Turns a network’s autostart on or off and returns the network read again.',
  })
  @ApiOkResponse({ type: NetworkActionResponseDto })
  async autostart(
    @CallerParam() caller: Caller,
    @NetworkRefParam() ref: NetworkRef,
    @Body() dto: SetNetworkAutostartDto,
  ): Promise<NetworkActionResponseDto> {
    return this.respond(
      await this.actions.setAutostart(caller, ref, dto.enabled),
    );
  }

  private respond({
    host,
    network,
  }: NetworkActionResult): NetworkActionResponseDto {
    return { host: hostReadStatusDto(host), network: networkDto(network) };
  }
}
