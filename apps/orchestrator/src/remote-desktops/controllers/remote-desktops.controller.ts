import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import {
  type CreateRemoteDesktop,
  createRemoteDesktopSchema,
  type CreateRemoteDesktopSession,
  createRemoteDesktopSessionSchema,
  type RemoteDesktop,
  type RemoteDesktopAttempts,
  type RemoteDesktopCheck,
  type RemoteDesktopHosts,
  type RemoteDesktopIdentity,
  type RemoteDesktops,
  type RemoteDesktopSession,
  type TrustRemoteDesktop,
  trustRemoteDesktopSchema,
  type UpdateRemoteDesktop,
  updateRemoteDesktopSchema,
} from '@rebroid/core/contracts/remote-desktops';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { RemoteDesktopsService } from '../desktops/remote-desktops.service';
import { REMOTE_DESKTOPS_FEATURE } from '../remote-desktops-feature';
import type { Caller } from '../scope/caller';
import { CallerParam } from '../scope/caller.decorator';
import { RemoteDesktopSessionsService } from '../sessions/remote-desktop-sessions.service';

/** The remote desktops of the caller the BFF names in its headers. */
@Controller('remote-desktops')
@RequiresFeature(REMOTE_DESKTOPS_FEATURE)
export class RemoteDesktopsController {
  constructor(
    private readonly desktops: RemoteDesktopsService,
    private readonly sessions: RemoteDesktopSessionsService,
  ) {}

  @Get()
  list(@CallerParam() caller: Caller): Promise<RemoteDesktops> {
    return this.desktops.list(caller);
  }

  /**
   * Where the caller’s remote desktops can connect from: the server that Rebroid
   * runs on, and the hosts of the agents where an administrator turned it on.
   */
  @Get('hosts')
  hosts(@CallerParam() caller: Caller): RemoteDesktopHosts {
    return this.desktops.connectingHosts(caller);
  }

  /**
   * Saves a remote desktop for the caller. Nothing connects to it, so an
   * address that Rebroid refuses is only found out when a session opens. 409
   * `remote_desktop_limit_reached` at 50 for one account, and
   * `saved_sign_in_missing` for a sign-in that is not the caller’s. 403
   * `agent_not_allowed` for a host that no zone of the caller has, and 503
   * `remote_desktop_agent_unavailable` where remote desktops are off.
   */
  @Post()
  create(
    @CallerParam() caller: Caller,
    @Body({ schema: createRemoteDesktopSchema }) dto: CreateRemoteDesktop,
  ): Promise<RemoteDesktop> {
    return this.desktops.create(caller, dto);
  }

  /**
   * One remote desktop. Not found when it is outside the caller’s scope, here
   * and below.
   */
  @Get(':id')
  get(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<RemoteDesktop> {
    return this.desktops.get(caller, id);
  }

  /**
   * Changes a remote desktop. Another protocol, host or port, or another host to connect from, ends its sessions,
   * forgets the trusted certificate or host key, and no account’s saved sign-in
   * is used there until it is chosen again.
   */
  @Put(':id')
  update(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: updateRemoteDesktopSchema }) dto: UpdateRemoteDesktop,
  ): Promise<RemoteDesktop> {
    return this.desktops.update(caller, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.desktops.remove(caller, id);
  }

  /**
   * Trusts another certificate or host key from now on. 409
   * `remote_identity_not_offered` for one that the computer did not offer in
   * the last 10 minutes.
   */
  @Put(':id/identity')
  trust(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: trustRemoteDesktopSchema })
    { fingerprint }: TrustRemoteDesktop,
  ): Promise<RemoteDesktopIdentity> {
    return this.desktops.trust(caller, id, fingerprint);
  }

  /**
   * What became of the caller’s last connections to this computer, since
   * Rebroid started.
   */
  @Get(':id/attempts')
  attempts(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<RemoteDesktopAttempts> {
    return this.sessions.attemptsOf(caller, id);
  }

  /**
   * Connects to the computer up to where a sign-in would start, and says how far
   * that got. It trusts no certificate or host key. It counts as a session: 429
   * `rate_limited` after too many in 5 minutes. 503 `remote_desktop_unavailable`
   * without the stream relay, and `remote_desktop_agent_unavailable` when its
   * agent cannot connect.
   */
  @Post(':id/check')
  @HttpCode(200)
  check(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<RemoteDesktopCheck> {
    return this.sessions.check(caller, id);
  }

  /**
   * Gives a single-use session on a remote desktop, valid for 60 seconds.
   * Rebroid signs in with the caller’s saved sign-in, which for RDP is in the
   * answer. 403 `agent_not_allowed` when no zone of the caller has the host it connects
   * from. 503 `remote_desktop_unavailable` without the stream relay, and
   * `remote_desktop_agent_unavailable` when its agent cannot connect; 429
   * `remote_desktop_session_limit` over a limit, and `rate_limited` after too
   * many attempts in 5 minutes.
   */
  @Post(':id/sessions')
  open(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: createRemoteDesktopSessionSchema })
    dto: CreateRemoteDesktopSession,
  ): Promise<RemoteDesktopSession> {
    return this.sessions.mint(caller, id, dto);
  }
}
