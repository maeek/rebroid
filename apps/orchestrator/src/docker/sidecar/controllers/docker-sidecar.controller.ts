import {
  revokeDisplaySessionsSchema,
  type RevokeDisplaySessions,
} from '@rebroid/core/contracts/diagnostics';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
} from '@nestjs/common';
import { DockerSidecarService } from '../services/docker-sidecar.service';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';

@RequiresFeature('feature.android')
@Controller('platform/display-sidecar')
export class DockerSidecarController {
  constructor(private readonly sidecar: DockerSidecarService) {}

  @Get('health')
  health() {
    return this.sidecar.health();
  }

  @Post('repair')
  async repair() {
    await this.sidecar.repair();
    return this.sidecar.health();
  }

  @Get('sessions')
  listSessions() {
    return this.sidecar.listDisplaySessions();
  }

  /** Not behind the feature flag: a revocation must finish while Android is off. */
  @RequiresFeature()
  @Post('sessions/revoke')
  @HttpCode(200)
  revokeSessions(
    @Body({ schema: revokeDisplaySessionsSchema }) dto: RevokeDisplaySessions,
  ) {
    return this.sidecar.revokeDisplaySessions(dto.ownerUserIds);
  }

  @Delete('sessions/:id')
  releaseSession(@Param('id') id: string) {
    return this.sidecar.releaseDisplaySession(id);
  }
}
