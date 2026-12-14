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
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import {
  EGRESS_GATEWAYS,
  type EgressGatewaysPort,
} from '../contracts/egress-gateways.port';
import {
  AttachEgressGatewayDto,
  CreateEgressGatewayDto,
  EgressGatewayAttachPlanDto,
  EgressGatewayAttachResultDto,
  EgressGatewayCandidatesDto,
  EgressGatewayDto,
  EgressGatewayExitIpTestDto,
  EgressGatewayListDto,
  RebuildEgressGatewayDto,
  UpdateEgressGatewayDto,
} from '../dto/egress-gateway.dto';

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
  @ApiOkResponse({ type: EgressGatewayListDto })
  list(): Promise<EgressGatewayListDto> {
    return this.gateways.list();
  }

  @Get('candidates')
  @RequiresFeature('feature.egress-gateways')
  @ApiOperation({
    summary:
      'List running containers that can become egress gateways, excluding Rebroid containers and containers already used.',
  })
  @ApiOkResponse({ type: EgressGatewayCandidatesDto })
  async candidates(): Promise<EgressGatewayCandidatesDto> {
    return { containers: await this.gateways.listCandidates() };
  }

  @Post()
  @RequiresFeature('feature.egress-gateways')
  @ApiOperation({
    summary:
      'Register a running container as an egress gateway: attach it to a new egress network and start its adapter.',
  })
  @ApiCreatedResponse({ type: EgressGatewayDto })
  @ApiConflictResponse({
    description: 'The name or container is already used.',
  })
  @ApiServiceUnavailableResponse({
    description: 'Egress gateways are unavailable on this host.',
  })
  create(@Body() dto: CreateEgressGatewayDto): Promise<EgressGatewayDto> {
    return this.gateways.create(dto);
  }

  @Patch(':id')
  @ApiOperation({
    summary:
      'Rename an egress gateway or move it to another VPN container. A move detaches the previous container and attaches the new one with the same address.',
  })
  @ApiOkResponse({ type: EgressGatewayDto })
  @ApiNotFoundResponse({ description: 'No such egress gateway.' })
  @ApiConflictResponse({
    description: 'Another gateway has the name or uses the container.',
  })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateEgressGatewayDto,
  ): Promise<EgressGatewayDto> {
    return this.gateways.update(id, {
      name: dto.name,
      containerName: dto.containerName,
      keepAttached: dto.keepAttached,
    });
  }

  @Get(':id/attach-plan')
  @RequiresFeature('feature.egress-gateways')
  @ApiOperation({
    summary:
      'What attaching or rebuilding does to the VPN container: whether it restarts, and the containers that share its network.',
  })
  @ApiOkResponse({ type: EgressGatewayAttachPlanDto })
  @ApiNotFoundResponse({ description: 'No such egress gateway.' })
  attachPlan(@Param('id') id: string): Promise<EgressGatewayAttachPlanDto> {
    return this.gateways.getAttachPlan(id);
  }

  @Post(':id/attach')
  @HttpCode(200)
  @RequiresFeature('feature.egress-gateways')
  @ApiOperation({
    summary:
      "Attach the egress network to the VPN container, then start the adapter. By default Rebroid moves the tunnel's covering routes aside for a moment and restarts nothing; with `restart` it stops the container, attaches the network, starts it and restarts the containers that share its network.",
  })
  @ApiOkResponse({ type: EgressGatewayAttachResultDto })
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
    @Body() dto: AttachEgressGatewayDto,
  ): Promise<EgressGatewayAttachResultDto> {
    return this.gateways.attach(id, {
      keepAttached: dto.keepAttached,
      restart: dto.restart,
    });
  }

  @Post(':id/rebuild')
  @HttpCode(200)
  @RequiresFeature('feature.egress-gateways')
  @ApiOperation({
    summary:
      'Rebuild an egress gateway: remove its adapter, recreate a misconfigured egress network, attach the VPN container again and start the adapter.',
  })
  @ApiOkResponse({ type: EgressGatewayAttachResultDto })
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
    @Body() dto: RebuildEgressGatewayDto,
  ): Promise<EgressGatewayAttachResultDto> {
    return this.gateways.rebuild(id, { allowRestart: dto.allowRestart });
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
  @ApiOkResponse({ type: EgressGatewayExitIpTestDto })
  @ApiNotFoundResponse({ description: 'No such egress gateway.' })
  @ApiServiceUnavailableResponse({
    description: 'The gateway could not reach the exit IP service.',
  })
  test(@Param('id') id: string): Promise<EgressGatewayExitIpTestDto> {
    return this.gateways.testConnection(id);
  }
}
