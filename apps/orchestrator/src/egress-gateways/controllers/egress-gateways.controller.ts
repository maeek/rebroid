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
  CreateEgressGatewayDto,
  EgressGatewayCandidatesDto,
  EgressGatewayDto,
  EgressGatewayExitIpTestDto,
  EgressGatewayListDto,
  RenameEgressGatewayDto,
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
  @ApiOperation({ summary: 'Rename an egress gateway.' })
  @ApiOkResponse({ type: EgressGatewayDto })
  @ApiNotFoundResponse({ description: 'No such egress gateway.' })
  @ApiConflictResponse({ description: 'Another gateway has the name.' })
  rename(
    @Param('id') id: string,
    @Body() dto: RenameEgressGatewayDto,
  ): Promise<EgressGatewayDto> {
    return this.gateways.rename(id, dto.name);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Delete an egress gateway and remove its egress network and adapter.',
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
