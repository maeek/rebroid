import {
  displaySessionRevocationSchema,
  displaySessionSchema,
  revokeDisplaySessionsSchema,
  serviceHealthSchema,
  type RevokeDisplaySessions,
} from '@rebroid/core/contracts/diagnostics';
import { z } from 'zod';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { DockerSidecarService } from '../services/docker-sidecar.service';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';

@ApiTags('platform-display-sidecar')
@RequiresFeature('feature.android')
@Controller('platform/display-sidecar')
export class DockerSidecarController {
  constructor(private readonly sidecar: DockerSidecarService) {}

  @Get('health')
  @ApiOperation({ summary: 'Read display sidecar health.' })
  @ApiOkResponse({ standardSchema: serviceHealthSchema })
  health() {
    return this.sidecar.health();
  }

  @Post('repair')
  @ApiOperation({ summary: 'Restart or create the display sidecar.' })
  @ApiOkResponse({ standardSchema: serviceHealthSchema })
  async repair() {
    await this.sidecar.repair();
    return this.sidecar.health();
  }

  @Get('sessions')
  @ApiOperation({
    summary: 'List display sidecar sessions for administration.',
  })
  @ApiOkResponse({ standardSchema: z.array(displaySessionSchema) })
  listSessions() {
    return this.sidecar.listDisplaySessions();
  }

  /** Not behind the feature flag: a revocation must finish while Android is off. */
  @RequiresFeature()
  @Post('sessions/revoke')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Revoke display sessions for the supplied accounts.',
  })
  @ApiOkResponse({ standardSchema: displaySessionRevocationSchema })
  revokeSessions(
    @Body({ schema: revokeDisplaySessionsSchema }) dto: RevokeDisplaySessions,
  ) {
    return this.sidecar.revokeDisplaySessions(dto.ownerUserIds);
  }

  @Delete('sessions/:id')
  @ApiOperation({ summary: 'Release one display sidecar session.' })
  @ApiOkResponse({ standardSchema: displaySessionSchema })
  releaseSession(@Param('id') id: string) {
    return this.sidecar.releaseDisplaySession(id);
  }
}
