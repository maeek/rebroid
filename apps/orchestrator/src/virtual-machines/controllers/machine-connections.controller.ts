import {
  Body,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import {
  type RemoteDesktopAttempts,
  type RemoteDesktopCheck,
  type RemoteDesktopIdentity,
  type RemoteDesktopSession,
  type TrustRemoteDesktop,
  trustRemoteDesktopSchema,
} from '@rebroid/core/contracts/remote-desktops';
import {
  type CreateMachineConnectionSession,
  createMachineConnectionSessionSchema,
  type MachineConnection,
  type MachineConnections,
  type SaveMachineConnection,
  saveMachineConnectionSchema,
} from '@rebroid/core/virtual-machines/connections';
import type { MachineRef } from '@rebroid/libvirt-adapter/contracts';
import { VIRTUAL_MACHINES_FEATURE } from '../../feature-flags/feature-flag.registry';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { MachineConnectionsService } from '../console/connections/machine-connections.service';
import { ConsoleSessionService } from '../console/sessions/console-session.service';
import { connectionSessionDto } from '../dto/console-session.dto';
import type { Caller } from '../scope/caller';
import { CallerParam } from '../scope/caller.decorator';
import { MachineRefParam } from '../scope/host-object-ref.decorator';
import { VirtualMachinesController } from './virtual-machines-controller.decorator';

/** Every route but the removal, which has to work while the feature is off. */
const RequiresLinkedDesktops = () =>
  RequiresFeature(VIRTUAL_MACHINES_FEATURE, 'feature.remote-desktops');

/** The remote desktops linked to a machine. Web checks who may add one with a typed address. */
@VirtualMachinesController(
  'virtual-machines/hosts/:hostId/machines/:uuid/connections',
)
export class MachineConnectionsController {
  constructor(
    private readonly connections: MachineConnectionsService,
    private readonly sessions: ConsoleSessionService,
  ) {}

  /**
   * The remote desktops linked to the machine, and which addresses a new one
   * can have. Not found when the machine is outside the caller’s scope, here
   * and below.
   */
  @Get()
  @RequiresLinkedDesktops()
  list(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
  ): Promise<MachineConnections> {
    return this.connections.list(caller, ref);
  }

  /**
   * Links a remote desktop to the machine. Nothing connects to it. 409
   * `machine_connection_limit_reached` at 10 for one machine, and
   * `machine_connection_duplicate` for RDP on port 3389 without an address,
   * which the console offers anyway, and `saved_sign_in_missing` for a sign-in
   * that is not the caller’s. Without an address, 422 `unsupported` when
   * Rebroid cannot reach the host’s guests or reaches the host over SSH, and
   * `agent_outdated` when its agent needs an update. With one, 503
   * `remote_desktop_unavailable` without the stream relay.
   */
  @Post()
  @RequiresLinkedDesktops()
  create(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Body({ schema: saveMachineConnectionSchema }) dto: SaveMachineConnection,
  ): Promise<MachineConnection> {
    return this.connections.create(caller, ref, dto);
  }

  /**
   * Changes a linked remote desktop. Another protocol, host or port ends its
   * sessions, forgets the trusted certificate or host key and which saved
   * sign-in each account uses, and is refused as for a new one.
   */
  @Put(':id')
  @RequiresLinkedDesktops()
  update(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: saveMachineConnectionSchema }) dto: SaveMachineConnection,
  ): Promise<MachineConnection> {
    return this.connections.change(caller, ref, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.connections.remove(caller, ref, id);
  }

  /**
   * Trusts another certificate or host key from now on. 409
   * `remote_identity_not_offered` for one that was not offered in the last 10
   * minutes.
   */
  @Put(':id/identity')
  @RequiresLinkedDesktops()
  trust(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: trustRemoteDesktopSchema })
    { fingerprint }: TrustRemoteDesktop,
  ): Promise<RemoteDesktopIdentity> {
    return this.connections.trust(caller, ref, id, fingerprint);
  }

  /**
   * What became of the caller’s last connections to this computer, since
   * Rebroid started.
   */
  @Get(':id/attempts')
  @RequiresLinkedDesktops()
  attempts(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Param('id', ParseUUIDPipe) id: string,
  ): RemoteDesktopAttempts {
    return this.sessions.attemptsOf(caller, ref, id);
  }

  /**
   * Connects to the computer up to where a sign-in would start, and says how far
   * that got. It trusts no certificate or host key, and is refused as a session
   * is, except for a workflow.
   */
  @Post(':id/check')
  @HttpCode(200)
  @RequiresLinkedDesktops()
  check(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<RemoteDesktopCheck> {
    return this.sessions.checkConnection(caller, ref, id);
  }

  /**
   * Takes a single-use session on a linked remote desktop of a running or
   * paused machine, valid for 60 seconds. It is a console session of the
   * machine: its path is `/console/vm/sessions/<sessionId>`, it ends with the
   * machine’s run, and it needs an account that may control the machine and use
   * its clipboard. Rebroid signs in with the caller’s saved sign-in, which for
   * RDP is in the answer. 409 `console_unavailable_state` for a machine that is
   * off, `rdp_blocked_by_workflow` or `rdp_workflow_active` while a workflow
   * uses it, and `rdp_address_unknown` when its host finds no address; 422 and
   * 503 as for a new one, and an error while the remote desktops feature is
   * off; 429 `console_session_limit` over a limit, and `rate_limited` after 30
   * sessions of the account in 5 minutes.
   */
  @Post(':id/sessions')
  @RequiresLinkedDesktops()
  async open(
    @CallerParam() caller: Caller,
    @MachineRefParam() ref: MachineRef,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: createMachineConnectionSessionSchema })
    dto: CreateMachineConnectionSession,
  ): Promise<RemoteDesktopSession> {
    return connectionSessionDto(
      await this.sessions.mintConnection(caller, ref, id, dto),
    );
  }
}
