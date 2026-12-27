import { Body, Post } from '@nestjs/common';
import { ApiCreatedResponse, ApiOperation } from '@nestjs/swagger';
import {
  type ConsoleSession,
  consoleSessionSchema,
  type CreateConsoleSession,
  createConsoleSessionSchema,
} from '@rebroid/core/virtual-machines/console';
import type { MachineRef } from '@rebroid/libvirt-adapter/contracts';
import { ConsoleSessionService } from '../console/sessions/console-session.service';
import { consoleSessionDto } from '../dto/console-session.dto';
import type { Caller } from '../scope/caller';
import { CallerParam } from '../scope/caller.decorator';
import { MachineRefParam } from '../scope/host-object-ref.decorator';
import { VirtualMachinesController } from './virtual-machines-controller.decorator';

/** Opens a viewer console session for a machine. The browser then connects to its WebSocket through the edge. */
@VirtualMachinesController(
  'virtual-machines/hosts/:hostId/machines/:uuid/console/sessions',
)
export class VmConsoleSessionsController {
  constructor(private readonly sessions: ConsoleSessionService) {}

  @Post()
  @ApiOperation({
    summary:
      'Takes a single-use console session for a running or paused machine, valid for 60 seconds. Not found outside the caller’s scope; 409 `console_unavailable_state`, `console_setup_required`, `console_restart_required` or `console_unreachable` when the console cannot open now; 429 `console_session_limit` over a limit; 502 `console_forwarding_refused` while the SSH host refuses console forwarding. `rdp` works without the VNC console: 403 `rdp_needs_full_access` without both capabilities; 409 `rdp_blocked_by_workflow` or `rdp_workflow_active` while a workflow uses the machine, `rdp_address_unknown` without an address of the guest; 422 when Rebroid cannot reach the host’s guests. For `rdp` the answer has the sign-in that the caller saved for it, unless `askSignIn` is set.',
  })
  @ApiCreatedResponse({ standardSchema: consoleSessionSchema })
  async create(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Body({ schema: createConsoleSessionSchema }) dto: CreateConsoleSession,
  ): Promise<ConsoleSession> {
    return consoleSessionDto(await this.sessions.mint(caller, ref, dto));
  }
}
