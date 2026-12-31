import {
  Body,
  Controller,
  HttpCode,
  Post,
  UseInterceptors,
} from '@nestjs/common';
import {
  type RevokeConsoleSessions,
  type RevokedConsoleSessions,
  revokeConsoleSessionsSchema,
} from '@rebroid/core/virtual-machines/console';
import { ConsoleSessionService } from '../console/sessions/console-session.service';
import { LibvirtErrorInterceptor } from './libvirt-error.interceptor';

/**
 * For the web service only (shared secret, no caller headers). Not behind
 * the feature flag: a revocation must stay possible while virtual machines
 * are turned off, so a web maintenance job can finish.
 */
@Controller('virtual-machines/console/sessions')
@UseInterceptors(LibvirtErrorInterceptor)
export class VmConsoleRevocationController {
  constructor(private readonly sessions: ConsoleSessionService) {}

  /**
   * Close the console sessions of the supplied accounts and refuse their
   * sessions that are not open yet.
   */
  @Post('revoke')
  @HttpCode(200)
  revoke(
    @Body({ schema: revokeConsoleSessionsSchema }) dto: RevokeConsoleSessions,
  ): RevokedConsoleSessions {
    return { revoked: this.sessions.revokeForUsers(dto.ownerUserIds) };
  }
}
