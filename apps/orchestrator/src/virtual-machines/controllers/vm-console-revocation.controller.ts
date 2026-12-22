import {
  Body,
  Controller,
  HttpCode,
  Post,
  UseInterceptors,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type RevokeConsoleSessions,
  revokeConsoleSessionsSchema,
} from '@rebroid/core/virtual-machines/console';
import { ConsoleSessionService } from '../console/sessions/console-session.service';
import { RevokedConsoleSessionsDto } from '../dto/console-revocation.dto';
import { LibvirtErrorInterceptor } from './libvirt-error.interceptor';

/**
 * For the web service only (shared secret, no caller headers). Not behind
 * the feature flag: a revocation must stay possible while virtual machines
 * are turned off, so a web maintenance job can finish.
 */
@ApiTags('virtual-machines')
@Controller('virtual-machines/console/sessions')
@UseInterceptors(LibvirtErrorInterceptor)
export class VmConsoleRevocationController {
  constructor(private readonly sessions: ConsoleSessionService) {}

  @Post('revoke')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Close the console sessions of the supplied accounts and refuse their sessions that are not open yet.',
  })
  @ApiOkResponse({ type: RevokedConsoleSessionsDto })
  revoke(
    @Body({ schema: revokeConsoleSessionsSchema }) dto: RevokeConsoleSessions,
  ): RevokedConsoleSessionsDto {
    return { revoked: this.sessions.revokeForUsers(dto.ownerUserIds) };
  }
}
