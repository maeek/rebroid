import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import {
  type RevokedWorkspaceStreams,
  type RevokeWorkspaceStreams,
  revokeWorkspaceStreamsSchema,
} from '@rebroid/core/contracts/container-workspace-streams';
import { WorkspaceStreamsService } from './workspace-streams.service';

/**
 * For the web service only (shared secret, no caller headers). Not behind the
 * feature flag: a revocation must stay possible while container workspaces are
 * turned off, so a web maintenance job can finish.
 */
@Controller('container-workspaces/streams')
export class WorkspaceStreamRevocationController {
  constructor(private readonly streams: WorkspaceStreamsService) {}

  /**
   * Closes the streams of the supplied accounts and refuses their tickets that
   * are not used yet.
   */
  @Post('revoke')
  @HttpCode(200)
  revoke(
    @Body({ schema: revokeWorkspaceStreamsSchema })
    { ownerUserIds }: RevokeWorkspaceStreams,
  ): RevokedWorkspaceStreams {
    return { revoked: this.streams.revokeForUsers(ownerUserIds) };
  }
}
