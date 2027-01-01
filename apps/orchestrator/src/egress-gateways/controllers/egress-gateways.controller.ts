import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import {
  attachEgressGatewaySchema,
  createEgressGatewaySchema,
  rebuildEgressGatewaySchema,
  updateEgressGatewaySchema,
  type AttachEgressGateway,
  type CreateEgressGateway,
  type EgressGateway,
  type EgressGatewayAttachPlan,
  type EgressGatewayAttachResult,
  type EgressGatewayCandidates,
  type EgressGatewayExitIpTest,
  type EgressGatewayList,
  type RebuildEgressGateway,
  type UpdateEgressGateway,
} from '@rebroid/core/contracts/egress-gateways';
import { ByApiToken } from '../../common/by-api-token.decorator';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import {
  EGRESS_GATEWAYS,
  type EgressGatewaysPort,
} from '../contracts/egress-gateways.port';

/** Platform-admin only; web authorizes the caller. */
@Controller('egress-gateways')
export class EgressGatewaysController {
  constructor(
    @Inject(EGRESS_GATEWAYS) private readonly gateways: EgressGatewaysPort,
  ) {}

  @Get()
  list(): Promise<EgressGatewayList> {
    return this.gateways.list();
  }

  /**
   * List running containers that can become egress gateways, excluding Rebroid
   * containers and containers already used.
   */
  @Get('candidates')
  @RequiresFeature('feature.egress-gateways')
  async candidates(): Promise<EgressGatewayCandidates> {
    return { containers: await this.gateways.listCandidates() };
  }

  /**
   * Register a running container as an egress gateway: attach it to a new
   * egress network and start its adapter.
   */
  @Post()
  @RequiresFeature('feature.egress-gateways')
  create(
    @Body({ schema: createEgressGatewaySchema }) dto: CreateEgressGateway,
    @ByApiToken() byApiToken: boolean,
  ): Promise<EgressGateway> {
    return this.gateways.create(dto, { byApiToken });
  }

  /**
   * Rename an egress gateway or move it to another VPN container. A move
   * detaches the previous container and attaches the new one with the same
   * address.
   */
  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body({ schema: updateEgressGatewaySchema }) dto: UpdateEgressGateway,
    @ByApiToken() byApiToken: boolean,
  ): Promise<EgressGateway> {
    return this.gateways.update(id, dto, { byApiToken });
  }

  /**
   * What attaching or rebuilding does to the VPN container: whether it
   * restarts, and the containers that share its network.
   */
  @Get(':id/attach-plan')
  @RequiresFeature('feature.egress-gateways')
  attachPlan(@Param('id') id: string): Promise<EgressGatewayAttachPlan> {
    return this.gateways.getAttachPlan(id);
  }

  /**
   * Attach the egress network to the VPN container, then start the adapter. By
   * default Rebroid moves the tunnel's covering routes aside for a moment and
   * restarts nothing; with `restart` it stops the container, attaches the
   * network, starts it and restarts the containers that share its network. 409:
   * The VPN container is missing, or `restartAvailable` when the attach without
   * a restart did not work. 503: Docker failed or did not finish in time; the
   * message says whether the VPN container runs and names no Docker error.
   * `retryable` says whether repeating the request is safe; `inProgress` is set
   * when Rebroid keeps going after answering, so the client should watch the
   * gateway state instead of repeating it.
   */
  @Post(':id/attach')
  @HttpCode(200)
  @RequiresFeature('feature.egress-gateways')
  attach(
    @Param('id') id: string,
    @Body({ schema: attachEgressGatewaySchema }) dto: AttachEgressGateway,
    @ByApiToken() byApiToken: boolean,
  ): Promise<EgressGatewayAttachResult> {
    return this.gateways.attach(id, dto, { byApiToken });
  }

  /**
   * Rebuild an egress gateway: remove its adapter, recreate a misconfigured
   * egress network, attach the VPN container again and start the adapter. 409:
   * `conflict` with `restartRequired` when the VPN tunnel refuses the network
   * and `allowRestart` is not set. 503: Docker failed or did not finish in
   * time; the message names no Docker error. `retryable` says whether repeating
   * the request is safe; `inProgress` is set when Rebroid keeps going after
   * answering.
   */
  @Post(':id/rebuild')
  @HttpCode(200)
  @RequiresFeature('feature.egress-gateways')
  rebuild(
    @Param('id') id: string,
    @Body({ schema: rebuildEgressGatewaySchema }) dto: RebuildEgressGateway,
    @ByApiToken() byApiToken: boolean,
  ): Promise<EgressGatewayAttachResult> {
    return this.gateways.rebuild(id, dto, { byApiToken });
  }

  /**
   * Delete an egress gateway and remove its egress network and adapter. Answers
   * once the record is gone; when Docker is slow, the removal finishes in the
   * background. 409: `egress_gateway_in_use` with `details.devices` while
   * devices use the gateway.
   */
  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id') id: string): Promise<void> {
    await this.gateways.delete(id);
  }

  @Post(':id/test')
  @HttpCode(200)
  @RequiresFeature('feature.egress-gateways')
  test(@Param('id') id: string): Promise<EgressGatewayExitIpTest> {
    return this.gateways.testConnection(id);
  }
}
