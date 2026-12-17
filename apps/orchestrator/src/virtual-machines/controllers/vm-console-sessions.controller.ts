import { Body, Controller, Param, Post, UseInterceptors } from '@nestjs/common';
import { ApiCreatedResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { ConsoleSessionService } from '../console/sessions/console-session.service';
import {
  consoleSessionDto,
  ConsoleSessionDto,
  CreateConsoleSessionDto,
} from '../dto/console-session.dto';
import type { Caller } from '../scope/caller';
import { ApiCallerHeaders, CallerParam } from '../scope/caller.decorator';
import { LibvirtErrorInterceptor } from './libvirt-error.interceptor';
import { VIRTUAL_MACHINES_FEATURE } from '../../feature-flags/feature-flag.registry';

/** Opens a viewer console session for a machine. The browser then connects to its WebSocket through the edge. */
@ApiTags('virtual-machines')
@Controller('virtual-machines/hosts/:hostId/machines/:uuid/console/sessions')
@RequiresFeature(VIRTUAL_MACHINES_FEATURE)
@UseInterceptors(LibvirtErrorInterceptor)
@ApiCallerHeaders()
export class VmConsoleSessionsController {
  constructor(private readonly sessions: ConsoleSessionService) {}

  @Post()
  @ApiOperation({
    summary:
      'Takes a single-use console session for a running or paused machine, valid for 60 seconds. Not found outside the caller’s scope; 409 `console_unavailable_state`, `console_setup_required`, `console_restart_required` or `console_unreachable` when the console cannot open now; 429 `console_session_limit` over a limit; 502 `console_forwarding_refused` while the SSH host refuses console forwarding.',
  })
  @ApiCreatedResponse({ type: ConsoleSessionDto })
  async create(
    @CallerParam() caller: Caller,
    @Param('hostId') hostId: string,
    @Param('uuid') uuid: string,
    @Body() dto: CreateConsoleSessionDto,
  ): Promise<ConsoleSessionDto> {
    return consoleSessionDto(
      await this.sessions.mint(caller, { hostId, uuid }, dto.capabilities),
    );
  }
}
