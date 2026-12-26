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
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  type CreateRemoteDesktop,
  createRemoteDesktopSchema,
  type CreateRemoteDesktopSession,
  createRemoteDesktopSessionSchema,
  type RemoteDesktop,
  type RemoteDesktopIdentity,
  remoteDesktopIdentitySchema,
  type RemoteDesktops,
  remoteDesktopSchema,
  type RemoteDesktopSession,
  remoteDesktopSessionSchema,
  remoteDesktopsSchema,
  type TrustRemoteDesktop,
  trustRemoteDesktopSchema,
  type UpdateRemoteDesktop,
  updateRemoteDesktopSchema,
} from '@rebroid/core/contracts/remote-desktops';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { RemoteDesktopsService } from '../desktops/remote-desktops.service';
import { REMOTE_DESKTOPS_FEATURE } from '../remote-desktops-feature';
import type { Caller } from '../scope/caller';
import { ApiCallerHeaders, CallerParam } from '../scope/caller.decorator';
import { RemoteDesktopSessionsService } from '../sessions/remote-desktop-sessions.service';

/** The remote desktops of the caller the BFF names in its headers. */
@ApiTags('remote-desktops')
@Controller('remote-desktops')
@RequiresFeature(REMOTE_DESKTOPS_FEATURE)
@ApiCallerHeaders()
export class RemoteDesktopsController {
  constructor(
    private readonly desktops: RemoteDesktopsService,
    private readonly sessions: RemoteDesktopSessionsService,
  ) {}

  @Get()
  @ApiOperation({
    summary:
      'The remote desktops the caller may see, and whether this deployment can open them.',
  })
  @ApiOkResponse({ standardSchema: remoteDesktopsSchema })
  list(@CallerParam() caller: Caller): Promise<RemoteDesktops> {
    return this.desktops.list(caller);
  }

  @Post()
  @ApiOperation({
    summary:
      'Saves a remote desktop for the caller. Nothing connects to it, so an address that Rebroid refuses is only found out when a session opens. 409 `remote_desktop_limit_reached` at 50 for one account, and `saved_sign_in_missing` for a sign-in that is not the caller’s.',
  })
  @ApiCreatedResponse({ standardSchema: remoteDesktopSchema })
  create(
    @CallerParam() caller: Caller,
    @Body({ schema: createRemoteDesktopSchema }) dto: CreateRemoteDesktop,
  ): Promise<RemoteDesktop> {
    return this.desktops.create(caller, dto);
  }

  @Get(':id')
  @ApiOperation({
    summary:
      'One remote desktop. Not found when it is outside the caller’s scope, here and below.',
  })
  @ApiOkResponse({ standardSchema: remoteDesktopSchema })
  get(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<RemoteDesktop> {
    return this.desktops.get(caller, id);
  }

  @Put(':id')
  @ApiOperation({
    summary:
      'Changes a remote desktop. Another protocol, host or port ends its sessions, forgets the trusted certificate or host key, and no account’s saved sign-in is used there until it is chosen again.',
  })
  @ApiOkResponse({ standardSchema: remoteDesktopSchema })
  update(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: updateRemoteDesktopSchema }) dto: UpdateRemoteDesktop,
  ): Promise<RemoteDesktop> {
    return this.desktops.update(caller, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Deletes a remote desktop and ends its sessions.',
  })
  @ApiNoContentResponse()
  remove(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.desktops.remove(caller, id);
  }

  @Put(':id/identity')
  @ApiOperation({
    summary:
      'Trusts another certificate or host key from now on. 409 `remote_identity_not_offered` for one that the computer did not offer in the last 10 minutes.',
  })
  @ApiOkResponse({ standardSchema: remoteDesktopIdentitySchema })
  trust(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: trustRemoteDesktopSchema })
    { fingerprint }: TrustRemoteDesktop,
  ): Promise<RemoteDesktopIdentity> {
    return this.desktops.trust(caller, id, fingerprint);
  }

  @Post(':id/sessions')
  @ApiOperation({
    summary:
      'Gives a single-use session on a remote desktop, valid for 60 seconds. Rebroid signs in with the caller’s saved sign-in, which for RDP is in the answer. 503 `remote_desktop_unavailable` without the stream relay; 429 `remote_desktop_session_limit` over a limit, and `rate_limited` after too many attempts in 5 minutes.',
  })
  @ApiCreatedResponse({ standardSchema: remoteDesktopSessionSchema })
  open(
    @CallerParam() caller: Caller,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: createRemoteDesktopSessionSchema })
    dto: CreateRemoteDesktopSession,
  ): Promise<RemoteDesktopSession> {
    return this.sessions.mint(caller, id, dto);
  }
}
