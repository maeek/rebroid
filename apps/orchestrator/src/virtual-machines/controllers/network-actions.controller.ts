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
  type CreateNetwork,
  type CreateNetworkResponse,
  createNetworkSchema,
  type NetworkActionResponse,
  type NetworkXmlResponse,
  type SetNetworkAutostart,
  setNetworkAutostartSchema,
} from '@rebroid/core/virtual-machines/networks';
import type { NetworkRef } from '@rebroid/libvirt-adapter/contracts';
import { hostReadStatusDto } from '../dto/host-read-status.dto';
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

  /**
   * Defines a NAT or isolated network and optionally starts it. 409 when the
   * name is taken; 400 when the settings are not valid.
   */
  @Post()
  async create(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Body({ schema: createNetworkSchema }) dto: CreateNetwork,
  ): Promise<CreateNetworkResponse> {
    const { host, network, incomplete } = await this.actions.create(
      caller,
      hostId,
      dto,
    );
    return {
      host: hostReadStatusDto(host),
      network,
      incomplete,
    };
  }

  /**
   * Removes a stopped network’s definition. 409 while the network is active.
   */
  @Delete(':uuid')
  @HttpCode(204)
  async remove(
    @CallerParam() caller: Caller,
    @NetworkRefParam() ref: NetworkRef,
  ): Promise<void> {
    await this.actions.remove(caller, ref);
  }

  @Get(':uuid/xml')
  async xml(
    @CallerParam() caller: Caller,
    @NetworkRefParam() ref: NetworkRef,
  ): Promise<NetworkXmlResponse> {
    const { host, xml } = await this.model.getNetworkXml(caller, ref);
    return { host: hostReadStatusDto(host), xml };
  }

  /**
   * Starts, stops or restarts a network and returns it read again. 409 when the
   * network is already in that state (restart needs a running network).
   */
  @Post(':uuid/actions/:action')
  @HttpCode(200)
  async act(
    @CallerParam() caller: Caller,
    @NetworkRefParam() ref: NetworkRef,
    @Param('action') action: string,
  ): Promise<NetworkActionResponse> {
    if (!isPowerAction(action)) throw new NotFoundException();
    return this.respond(await this.actions.perform(caller, ref, action));
  }

  @Put(':uuid/autostart')
  async autostart(
    @CallerParam() caller: Caller,
    @NetworkRefParam() ref: NetworkRef,
    @Body({ schema: setNetworkAutostartSchema }) dto: SetNetworkAutostart,
  ): Promise<NetworkActionResponse> {
    return this.respond(
      await this.actions.setAutostart(caller, ref, dto.enabled),
    );
  }

  private respond({
    host,
    network,
  }: NetworkActionResult): NetworkActionResponse {
    return { host: hostReadStatusDto(host), network };
  }
}
