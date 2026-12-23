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
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  attachEgressGatewaySchema,
  createEgressGatewaySchema,
  egressGatewayAttachPlanSchema,
  egressGatewayAttachResultSchema,
  egressGatewayCandidatesSchema,
  egressGatewayExitIpTestSchema,
  egressGatewayListSchema,
  egressGatewaySchema,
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
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import {
  EGRESS_GATEWAYS,
  type EgressGatewaysPort,
} from '../contracts/egress-gateways.port';

/** Platform-admin only; web authorizes the caller. */
@ApiTags('egress-gateways')
@Controller('egress-gateways')
export class EgressGatewaysController {
  constructor(
    @Inject(EGRESS_GATEWAYS) private readonly gateways: EgressGatewaysPort,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'List egress gateways with their state and device counts.',
  })
  @ApiOkResponse({ standardSchema: egressGatewayListSchema })
  list(): Promise<EgressGatewayList> {
    return this.gateways.list();
  }

  @Get('candidates')
  @RequiresFeature('feature.egress-gateways')
  @ApiOperation({
    summary:
      'List running containers that can become egress gateways, excluding Rebroid containers and containers already used.',
  })
  @ApiOkResponse({ standardSchema: egressGatewayCandidatesSchema })
  async candidates(): Promise<EgressGatewayCandidates> {
    return { containers: await this.gateways.listCandidates() };
  }

  @Post()
  @RequiresFeature('feature.egress-gateways')
  @ApiOperation({
    summary:
      'Register a running container as an egress gateway: attach it to a new egress network and start its adapter.',
  })
  @ApiCreatedResponse({ standardSchema: egressGatewaySchema })
  @ApiConflictResponse({
    description: 'The name or container is already used.',
  })
  @ApiServiceUnavailableResponse({
    description: 'Egress gateways are unavailable on this host.',
  })
  create(
    @Body({ schema: createEgressGatewaySchema }) dto: CreateEgressGateway,
  ): Promise<EgressGateway> {
    return this.gateways.create(dto);
  }

  @Patch(':id')
  @ApiOperation({
    summary:
      'Rename an egress gateway or move it to another VPN container. A move detaches the previous container and attaches the new one with the same address.',
  })
  @ApiOkResponse({ standardSchema: egressGatewaySchema })
  @ApiNotFoundResponse({ description: 'No such egress gateway.' })
  @ApiConflictResponse({
    description: 'Another gateway has the name or uses the container.',
  })
  update(
    @Param('id') id: string,
    @Body({ schema: updateEgressGatewaySchema }) dto: UpdateEgressGateway,
  ): Promise<EgressGateway> {
    return this.gateways.update(id, dto);
  }

  @Get(':id/attach-plan')
  @RequiresFeature('feature.egress-gateways')
  @ApiOperation({
    summary:
      'What attaching or rebuilding does to the VPN container: whether it restarts, and the containers that share its network.',
  })
  @ApiOkResponse({ standardSchema: egressGatewayAttachPlanSchema })
  @ApiNotFoundResponse({ description: 'No such egress gateway.' })
  attachPlan(@Param('id') id: string): Promise<EgressGatewayAttachPlan> {
    return this.gateways.getAttachPlan(id);
  }

  @Post(':id/attach')
  @HttpCode(200)
  @RequiresFeature('feature.egress-gateways')
  @ApiOperation({
    summary:
      "Attach the egress network to the VPN container, then start the adapter. By default Rebroid moves the tunnel's covering routes aside for a moment and restarts nothing; with `restart` it stops the container, attaches the network, starts it and restarts the containers that share its network.",
  })
  @ApiOkResponse({ standardSchema: egressGatewayAttachResultSchema })
  @ApiNotFoundResponse({ description: 'No such egress gateway.' })
  @ApiConflictResponse({
    description:
      'The VPN container is missing, or `restartAvailable` when the attach without a restart did not work.',
  })
  @ApiServiceUnavailableResponse({
    description:
      'Docker failed or did not finish in time; the message says whether the VPN container runs and names no Docker error. `retryable` says whether repeating the request is safe; `inProgress` is set when Rebroid keeps going after answering, so the client should watch the gateway state instead of repeating it.',
  })
  attach(
    @Param('id') id: string,
    @Body({ schema: attachEgressGatewaySchema }) dto: AttachEgressGateway,
  ): Promise<EgressGatewayAttachResult> {
    return this.gateways.attach(id, dto);
  }

  @Post(':id/rebuild')
  @HttpCode(200)
  @RequiresFeature('feature.egress-gateways')
  @ApiOperation({
    summary:
      'Rebuild an egress gateway: remove its adapter, recreate a misconfigured egress network, attach the VPN container again and start the adapter.',
  })
  @ApiOkResponse({ standardSchema: egressGatewayAttachResultSchema })
  @ApiNotFoundResponse({ description: 'No such egress gateway.' })
  @ApiConflictResponse({
    description:
      '`conflict` with `restartRequired` when the VPN tunnel refuses the network and `allowRestart` is not set.',
  })
  @ApiServiceUnavailableResponse({
    description:
      'Docker failed or did not finish in time; the message names no Docker error. `retryable` says whether repeating the request is safe; `inProgress` is set when Rebroid keeps going after answering.',
  })
  rebuild(
    @Param('id') id: string,
    @Body({ schema: rebuildEgressGatewaySchema }) dto: RebuildEgressGateway,
  ): Promise<EgressGatewayAttachResult> {
    return this.gateways.rebuild(id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Delete an egress gateway and remove its egress network and adapter. Answers once the record is gone; when Docker is slow, the removal finishes in the background.',
  })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'No such egress gateway.' })
  @ApiConflictResponse({
    description:
      '`egress_gateway_in_use` with `details.devices` while devices use the gateway.',
  })
  async remove(@Param('id') id: string): Promise<void> {
    await this.gateways.delete(id);
  }

  @Post(':id/test')
  @HttpCode(200)
  @RequiresFeature('feature.egress-gateways')
  @ApiOperation({
    summary:
      'Ask the exit IP service through the gateway and store the exit IP and country.',
  })
  @ApiOkResponse({ standardSchema: egressGatewayExitIpTestSchema })
  @ApiNotFoundResponse({ description: 'No such egress gateway.' })
  @ApiServiceUnavailableResponse({
    description: 'The gateway could not reach the exit IP service.',
  })
  test(@Param('id') id: string): Promise<EgressGatewayExitIpTest> {
    return this.gateways.testConnection(id);
  }
}
