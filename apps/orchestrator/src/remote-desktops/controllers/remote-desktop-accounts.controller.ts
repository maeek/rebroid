import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type RemoveRemoteDesktopOwners,
  removedRemoteDesktopOwnersSchema,
  removeRemoteDesktopOwnersSchema,
  type RevokedRemoteDesktopSessions,
  revokedRemoteDesktopSessionsSchema,
  type RevokeRemoteDesktopSessions,
  revokeRemoteDesktopSessionsSchema,
} from '@rebroid/core/contracts/remote-desktops';
import { RemoteDesktopsService } from '../desktops/remote-desktops.service';
import { RemoteDesktopSessionsService } from '../sessions/remote-desktop-sessions.service';

/**
 * For the web service only (shared secret, no caller headers), when accounts
 * change or are deleted. Not behind the feature flag: both must work while
 * remote desktops are turned off, so that a web maintenance job can finish.
 */
@ApiTags('remote-desktops')
@Controller('remote-desktops')
export class RemoteDesktopAccountsController {
  constructor(
    private readonly desktops: RemoteDesktopsService,
    private readonly sessions: RemoteDesktopSessionsService,
  ) {}

  @Post('sessions/revoke')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Ends the remote desktop sessions of the supplied accounts, also those that are not opened yet.',
  })
  @ApiOkResponse({ standardSchema: revokedRemoteDesktopSessionsSchema })
  revoke(
    @Body({ schema: revokeRemoteDesktopSessionsSchema })
    { ownerUserIds }: RevokeRemoteDesktopSessions,
  ): RevokedRemoteDesktopSessions {
    return { revoked: this.sessions.revokeForUsers(ownerUserIds) };
  }

  @Post('owners/delete')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Deletes the remote desktops and the saved sign-ins of the supplied deleted accounts and ends every session on them.',
  })
  @ApiOkResponse({ standardSchema: removedRemoteDesktopOwnersSchema })
  async removeOwners(
    @Body({ schema: removeRemoteDesktopOwnersSchema })
    { ownerUserIds }: RemoveRemoteDesktopOwners,
  ): Promise<{ removed: number }> {
    return { removed: await this.desktops.removeOwners(ownerUserIds) };
  }
}
